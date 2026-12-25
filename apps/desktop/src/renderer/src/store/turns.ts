import type {
  DashboardEvent,
  TokenDeltaPayload,
  WorkCompletedPayload,
  WorkFailedPayload,
  WorkStartedPayload,
} from '@team-x/shared-types';

/** A reply being written now. */
export interface Turn {
  employeeId: string;
  /** What has streamed in here. */
  text: string;
  /** How much of the reply came before `text`, in a window opened after it had begun. */
  from: number;
  messageId: string | null;
}

/**
 * Running turns by thread, oldest first. A thread has one at a time; an
 * employee can have several, on a ticket and in a chat for example.
 */
export type Turns = Readonly<Record<string, Turn>>;

export interface EmployeeTurnFailure {
  threadId: string;
  error: string;
  at: number;
}

/** What an employee is doing, from the turn they started last. */
export interface EmployeeLiveState {
  status: 'idle' | 'thinking';
  currentStream: string;
  lastThreadId: string | null;
  lastMessageId: string | null;
  /**
   * Why this employee's latest turn failed: a refusal (Settings, Privacy, or a
   * missing API key) or a provider error. It stays until the next turn in that
   * thread starts or the user sends again.
   */
  lastFailure?: EmployeeTurnFailure | null;
}

export interface TurnState {
  turns: Turns;
  employeeLive: Readonly<Record<string, EmployeeLiveState>>;
}

const IDLE: EmployeeLiveState = {
  status: 'idle',
  currentStream: '',
  lastThreadId: null,
  lastMessageId: null,
};

function without(turns: Turns, threadId: string): Turns {
  const { [threadId]: _ended, ...rest } = turns;
  return rest;
}

function liveState(turns: Turns, employeeId: string, before = IDLE): EmployeeLiveState {
  const latest = Object.entries(turns)
    .filter(([, turn]) => turn.employeeId === employeeId)
    .at(-1);
  if (!latest) return { ...before, status: 'idle' };
  const [threadId, turn] = latest;
  return {
    ...before,
    status: 'thinking',
    currentStream: turn.text,
    lastThreadId: threadId,
    lastMessageId: turn.messageId,
  };
}

/** The state once `turns` has changed for one employee. */
function withTurns(state: TurnState, turns: Turns, employeeId: string): TurnState {
  const live = liveState(turns, employeeId, state.employeeLive[employeeId]);
  return { turns, employeeLive: { ...state.employeeLive, [employeeId]: live } };
}

function start(state: TurnState, { threadId, employeeId }: WorkStartedPayload): TurnState {
  // Removed first, so the turn that started last is always the last entry.
  const turns = {
    ...without(state.turns, threadId),
    [threadId]: { employeeId, text: '', from: 0, messageId: null },
  };
  return clearFailure(withTurns(state, turns, employeeId), employeeId, threadId);
}

function append(state: TurnState, employeeId: string, payload: TokenDeltaPayload): TurnState {
  const { threadId, messageId, offset, delta } = payload;
  const before = state.turns[threadId];
  const goesOn = before !== undefined && before.from + before.text.length === offset;
  const turn: Turn = {
    employeeId,
    text: goesOn ? before.text + delta : delta,
    from: goesOn ? before.from : offset,
    messageId,
  };
  return withTurns(state, { ...state.turns, [threadId]: turn }, employeeId);
}

/** Events recorded before the payload named the employee are matched by thread. */
type Ended<Payload> = Omit<Payload, 'employeeId'> & { employeeId?: string };

function end(state: TurnState, payload: { threadId: string; employeeId?: string }): TurnState {
  const employeeId = payload.employeeId ?? state.turns[payload.threadId]?.employeeId;
  if (!employeeId) return state;
  return withTurns(state, without(state.turns, payload.threadId), employeeId);
}

function fail(state: TurnState, payload: Ended<WorkFailedPayload>, at: number): TurnState {
  const { threadId } = payload;
  const employeeId = payload.employeeId ?? state.turns[threadId]?.employeeId;
  if (!employeeId) return state;
  const next = withTurns(state, without(state.turns, threadId), employeeId);
  const live = next.employeeLive[employeeId] ?? IDLE;
  const error = payload.error || 'The turn failed without a reason.';
  return {
    ...next,
    employeeLive: {
      ...next.employeeLive,
      [employeeId]: {
        ...live,
        currentStream: live.status === 'idle' ? '' : live.currentStream,
        lastFailure: { threadId, error, at },
      },
    },
  };
}

/** Forgets why the employee's last turn failed, in one thread or in any. */
export function clearFailure(state: TurnState, employeeId: string, threadId?: string): TurnState {
  const live = state.employeeLive[employeeId];
  if (!live?.lastFailure) return state;
  if (threadId !== undefined && live.lastFailure.threadId !== threadId) return state;
  return {
    ...state,
    employeeLive: { ...state.employeeLive, [employeeId]: { ...live, lastFailure: null } },
  };
}

/** Follows the turns the main process reports. Other events change nothing. */
export function applyTurnEvent(
  state: TurnState,
  event: DashboardEvent,
  /** The user is stopping this turn, so its end is no failure to report. */
  stopping = false,
): TurnState {
  switch (event.type) {
    case 'work.started':
      return start(state, event.payload as WorkStartedPayload);
    case 'token.delta':
      return append(state, event.actorId, event.payload as TokenDeltaPayload);
    case 'work.completed':
      return end(state, event.payload as Ended<WorkCompletedPayload>);
    case 'work.failed':
      return stopping
        ? end(state, event.payload as Ended<WorkFailedPayload>)
        : fail(state, event.payload as Ended<WorkFailedPayload>, Date.now());
    default:
      return state;
  }
}
