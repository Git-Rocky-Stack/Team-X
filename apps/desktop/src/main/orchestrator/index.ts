/**
 * The orchestrator: decides which employee works when.
 *
 * Turns wait in one queue. A turn starts when its conversation is free, its
 * workspace is neither paused nor archived, its budgets allow it, and both the
 * app and its provider have a free slot. Only this module knows all of that, so
 * the queue lives here. What a turn does is in `run-turn.ts`, what a conversation
 * keeps between turns in `thread-memory.ts`, and the contract in `contracts.ts`.
 *
 * Three rules to keep:
 *   - Everything about a turn is looked up when it starts, not when it is
 *     queued, so a turn that waited sees the world as it is then. What rules it
 *     out, or makes it wait, is looked at once more right before its run opens.
 *   - `shutdown` refuses new turns before it waits for the running ones.
 *   - A queued turn is also a row, until it starts or is given up, and the row
 *     goes first: whoever gives a turn up can rely on it. What the app closes on
 *     keeps its row, and the next start queues it again (`boot/queued-turns.ts`).
 *     A meeting's turn has none: a meeting ends.
 */

import type {
  PauseReason,
  WaitingMessage,
  WorkHoldReason,
  WorkQueuedPayload,
} from '@team-x/shared-types';

import type { MessageRow } from '../db/repos/messages.js';
import { findStaff } from '../services/staff.js';

import type { EnqueueAgentReplyFn } from './built-in-tools.js';
import { createColleagueAssignment } from './colleague-assignment.js';
import { createCompanyPauses } from './company-pauses.js';
import type {
  BuildOrchestratorOptions,
  CalledOff,
  EnqueueAgentReplyArgs,
  EnqueueChatArgs,
  MeetingTurnArgs,
  Orchestrator,
  ResolvedProvider,
  UpdateConcurrencyArgs,
} from './contracts.js';
import {
  DROPPED_BY_ARCHIVE_MESSAGE,
  HeldBackError,
  NOT_SAVED_MESSAGE,
  describeDeparture,
  describeHold,
  describePause,
} from './held-turns.js';
import { createRequestWithdrawal } from './request-withdrawal.js';
import { type TurnTask, createTurnRunner } from './run-turn.js';
import { createThreadMemory } from './thread-memory.js';
import { AppClosingError, TurnStoppedError } from './turn-abort.js';
import { latestResumeOrigin } from './turn-context.js';
import { createInstructionUpdate } from './turn-instruction.js';
import { createTurnRelevance, isCalledOffBy } from './turn-relevance.js';
import { createTurnSlots } from './turn-slots.js';
import { markWorkFailureReported } from './work-failure-reports.js';

export type * from './contracts.js';

interface PendingTask extends TurnTask {
  /** What the turn waits for, once that was announced. */
  heldFor?: WorkHoldReason;
  onStarted?: () => void;
  resolve: () => void;
  reject: (reason: unknown) => void;
}

/** A turn that may start now, and what it starts with. */
interface ReadyTurn {
  task: PendingTask;
  companyId: string;
  provider: ResolvedProvider;
}

const SHUTDOWN_GRACE_MS = 3_000;
/** An aborted turn only has to write its last rows. */
const SHUTDOWN_ABORT_WAIT_MS = 5_000;

/** Whether `work` settled within `ms`. */
async function settlesWithin(work: Promise<void>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([work.then(() => true as const), timeUp]);
  } finally {
    clearTimeout(timer);
  }
}

export function buildOrchestrator(opts: BuildOrchestratorOptions): Orchestrator {
  const {
    bus,
    messagesRepo,
    budgetGovernance,
    employeesRepo,
    companiesRepo,
    threadsRepo,
    turnRequestsRepo,
    runInTransaction,
    resolveProvider,
    runCheckpointService,
    shutdownGraceMs = SHUTDOWN_GRACE_MS,
  } = opts;

  let paused = false;
  let dispatching = false;
  let dispatchRequested = false;
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;

  const pending: PendingTask[] = [];
  /** Out of the queue, but their runs have not started: their prompt is being prepared. */
  const preparing = new Map<PendingTask, AbortController>();
  /** The threads with an open run. */
  const replying = new Map<string, TurnTask>();
  const slots = createTurnSlots(opts);

  const pauses = createCompanyPauses({
    bus,
    setStatus: (companyId, status) => companiesRepo.setStatus(companyId, status),
    onChange: (companyId) => {
      announcePausedTurns(companyId);
      scheduleDispatch();
    },
  });

  const enqueueAgentReply: EnqueueAgentReplyFn = ({ triggerMessageId: messageId, ...request }) =>
    enqueuePending({ kind: 'agent-reply', messageId, ...request });

  const isNeeded = createTurnRelevance(opts);
  const updateConversation = createInstructionUpdate(opts);
  const withdrawal = createRequestWithdrawal({
    ...opts,
    isAskedOfOthers: ({ threadId, employeeId, messageId }) =>
      [...waitingTurns(), ...replying.values()].some(
        (task) =>
          task.threadId === threadId &&
          task.messageId === messageId &&
          task.employeeId !== employeeId,
      ),
  });
  const memory = createThreadMemory(opts);
  const runTurn = createTurnRunner({
    ...opts,
    memory,
    updateInstruction: updateInstructions,
    readConversation,
    isWithinBudget: async (...asked) => (await askBudgets(...asked)).allowed,
    payingTicketOf,
    whyNotNow,
    withdrawRequest: withdrawal.withdraw,
    enqueueAgentReply,
    materializeColleagueAssignment: createColleagueAssignment(opts),
  });

  /**
   * Brings up to date what the turn is asked, and what waits here for others: a ticket
   * that somebody else has is read by everybody on it. Returns whether any of it changed.
   */
  function updateInstructions(task: TurnTask): boolean {
    const { threadId } = task;
    const others = waitingTurns().filter((other) => other.threadId === threadId);
    return updateConversation(threadId, [task, ...others]);
  }

  /** Leaves out what the employee is asked later, and what the schedule asks of somebody else. */
  function readConversation({ threadId, employeeId, messageId }: TurnTask): MessageRow[] {
    const waiting = pending.filter(
      (task) =>
        task.threadId === threadId &&
        task.messageId !== messageId &&
        (task.employeeId === employeeId || task.source?.kind === 'schedule'),
    );
    const isWaiting = new Set(waiting.map((task) => task.messageId));
    const standing = messagesRepo.listStanding(threadId, employeeId);
    return standing.filter((row) => !isWaiting.has(row.id));
  }

  /** Why somebody who is not on the staff does not answer. */
  function absenceOf(employeeId: string): Error {
    const employee = employeesRepo.getById(employeeId);
    if (employee) return new Error(describeDeparture(employee.name));
    return new Error(`orchestrator: employee not found: ${employeeId}`);
  }

  /** What keeps a prepared turn from starting. The queue then says so, and holds or refuses it. */
  function whyNotNow(task: TurnTask): 'held' | 'not-needed' | null {
    // Started now, it would be cut off. Its request stays for the next start.
    if (shuttingDown) throw new AppClosingError();
    const companyId = threadsRepo.getById(task.threadId)?.companyId;
    if (companyId && isArchived(companyId)) {
      withdrawal.closeUnanswered(task);
      throw new Error(DROPPED_BY_ARCHIVE_MESSAGE);
    }
    if (!findStaff(employeesRepo, task.employeeId)) throw absenceOf(task.employeeId);
    if (!isNeeded(task)) return 'not-needed';
    // Prepared with words that have been corrected since, it is prepared again.
    if (updateInstructions(task)) return 'held';
    return companyId && pausesOf(task, companyId).length > 0 ? 'held' : null;
  }

  /** The ticket scheduled work is for, also when it is asked for in another conversation. */
  function payingTicketOf({ source }: TurnTask): string | null {
    if (source?.kind !== 'schedule') return null;
    return opts.scheduleItemsRepo?.getById(source.scheduleItemId)?.ticketId ?? null;
  }

  async function askBudgets(task: TurnTask, companyId: string, provider?: ResolvedProvider) {
    const admission = await budgetGovernance?.assertExecutionAllowed?.({
      companyId,
      employeeId: task.employeeId,
      threadId: task.threadId,
      ticketId: payingTicketOf(task),
      ...(provider ? { runtimeProfileId: provider.runtimeProfileId ?? null } : {}),
      executionKind: 'agentic',
    });
    return admission ?? ({ allowed: true } as const);
  }

  /**
   * Whether budgets let this turn start. One that needs a decision, or whose
   * workspace was just paused, stays queued; one that is refused outright fails.
   */
  async function admitByBudget(task: PendingTask, companyId: string): Promise<boolean> {
    const admission = await askBudgets(task, companyId);
    if (admission.allowed) return true;
    if (!pending.includes(task)) return false;
    if (task.meetingPrompt !== undefined) {
      refuse(task, companyId, new HeldBackError(admission.reason ?? 'A budget does not allow it.'));
      return false;
    }

    const approval = admission.approvalItem?.status === 'pending' ? admission.approvalItem : null;
    if (!approval && pauses.reasonsFor(companyId).length > 0) return false;
    if (approval && task.heldFor === 'budget-approval') return false;

    const reason =
      admission.reason ??
      (approval
        ? 'Execution is waiting on budget approval before the run can start.'
        : 'Execution is blocked by budget policy before the run can start.');
    memory.recordRunCheckpoint({
      companyId,
      threadId: task.threadId,
      employeeId: task.employeeId,
      messageId: task.messageId,
      rows: readConversation(task),
      packedContext: null,
      checkpointKind: approval ? 'approval-blocked' : 'budget-blocked',
      progressSummary: approval
        ? 'Run could not start because budget approval is still pending.'
        : 'Run could not start because budget policy blocked execution.',
      blockers: [
        {
          kind: approval ? 'approval' : 'budget',
          refId: approval?.id ?? admission.policy?.id ?? admission.approvalItem?.id ?? null,
          summary: reason,
        },
      ],
      nextAction: approval
        ? 'Review the pending budget approval. The run starts once it is approved.'
        : 'Adjust the budget policy or approval state, then retry from the latest checkpoint.',
      unresolvedApprovalRefs: approval ? [approval.id] : [],
      resumeOrigin: latestResumeOrigin(runCheckpointService, companyId, task.threadId),
    });

    if (approval) hold(task, companyId, 'budget-approval');
    else refuse(task, companyId, new HeldBackError(reason));
    return false;
  }

  /**
   * Tell the dashboard a turn was refused before it started — a provider the
   * privacy tier forbids, a missing API key, a disabled provider. Every caller
   * otherwise only logs the rejection, so the employee would just never
   * answer. Best-effort: the caller still receives the error.
   */
  function reportRefusedTurn(task: TurnTask, companyId: string, err: unknown): void {
    try {
      bus.emit({
        type: 'work.failed',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: {
          threadId: task.threadId,
          employeeId: task.employeeId,
          messageId: task.messageId,
          error: err instanceof Error ? err.message : String(err),
          ...(err instanceof HeldBackError ? { heldBack: true } : {}),
        },
      });
      markWorkFailureReported(err);
    } catch (emitErr) {
      console.error(
        `[orchestrator] failed to report a refused turn for thread=${task.threadId} ` +
          `employee=${task.employeeId}:`,
        emitErr,
      );
    }
  }

  function remember(task: TurnTask): void {
    if (task.meetingPrompt !== undefined) return;
    turnRequestsRepo.add(task);
    // Called off before and asked again, it stands again.
    messagesRepo.reinstate(task.messageId);
  }

  /** The turn started, or never will. */
  function forget(task: TurnTask): void {
    if (task.meetingPrompt === undefined) turnRequestsRepo.remove(task);
  }

  /** `forget` for a turn that has failed already: the next start then asks for it once more. */
  function tryToForget(task: TurnTask): void {
    try {
      forget(task);
    } catch (err) {
      console.error(
        `[orchestrator] a turn that failed stays queued for the next start, thread=${task.threadId}:`,
        err,
      );
    }
  }

  /** Takes a turn out of the queue. False when it is no longer in it. */
  function dequeue(task: PendingTask): boolean {
    const index = pending.indexOf(task);
    if (index !== -1) pending.splice(index, 1);
    return index !== -1;
  }

  /** Takes a turn out of the queue and tells its caller why. */
  function drop(task: PendingTask, err: unknown): void {
    if (!dequeue(task)) return;
    if (!(err instanceof AppClosingError)) tryToForget(task);
    task.reject(err);
  }

  /** Drops a turn that may not start, and tells the person. */
  function refuse(task: PendingTask, companyId: string, err: unknown): void {
    if (!pending.includes(task)) return;
    reportRefusedTurn(task, companyId, err);
    drop(task, err);
  }

  const nameOf = (employeeId: string) => employeesRepo.getById(employeeId)?.name ?? 'The employee';

  /** Keeps a turn queued and tells the person what it waits for, once per reason. */
  function hold(task: PendingTask, companyId: string, holdReason: WorkHoldReason): void {
    if (task.heldFor === holdReason) return;
    task.heldFor = holdReason;
    const { threadId, employeeId, messageId } = task;
    try {
      bus.emit<WorkQueuedPayload>({
        type: 'work.queued',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: {
          threadId,
          employeeId,
          messageId,
          holdReason,
          message: describeHold(holdReason, nameOf(employeeId)),
        },
      });
    } catch (err) {
      console.error(`[orchestrator] failed to announce a held turn for thread=${threadId}:`, err);
    }
  }

  /** Why this turn may not start now. A turn in a meeting is what the meeting pause makes room for. */
  function pausesOf(task: TurnTask, companyId: string): PauseReason[] {
    const reasons = pauses.reasonsFor(companyId);
    return task.meetingPrompt === undefined
      ? reasons
      : reasons.filter((reason) => reason !== 'meeting');
  }

  /** Tells every queued turn of this company what the pause means for it. */
  function announcePausedTurns(companyId: string): void {
    const [reason] = pauses.reasonsFor(companyId);
    for (const task of pending) {
      if (task.meetingPrompt !== undefined) continue;
      if (threadsRepo.getById(task.threadId)?.companyId !== companyId) continue;
      if (reason) hold(task, companyId, reason);
      else task.heldFor = undefined;
    }
  }

  /** The turns that have no run yet: what is being prepared, then what waits. */
  const waitingTurns = () => [...preparing.keys(), ...pending];

  /** Takes a turn out of the queue. What was being prepared for it can start nothing any more. */
  function withdraw(task: PendingTask, reason: Error): void {
    dequeue(task);
    const preparation = preparing.get(task);
    preparing.delete(task);
    preparation?.abort(reason);
  }

  /** Gives up a turn that has no run yet. It is stored first: if that fails, the turn still waits. */
  function giveUp(task: PendingTask, reason: Error): void {
    runInTransaction(() => {
      forget(task);
      withdrawal.closeUnanswered(task);
    });
    withdraw(task, reason);
    task.reject(reason);
  }

  /** Nobody pressed Stop on these, so the person is told, and nothing goes on waiting for them. */
  function dropForArchive(companyId: string, task: PendingTask): void {
    if (task.meetingPrompt !== undefined) {
      giveUp(task, new TurnStoppedError());
      return;
    }
    const reason = new HeldBackError(DROPPED_BY_ARCHIVE_MESSAGE);
    giveUp(task, reason);
    reportRefusedTurn(task, companyId, reason);
  }

  /**
   * Ends turns that nobody needs any more. That is no failure, so their callers hear
   * of none. Where the request alone would read as if it still held, a note follows
   * it. A ticket that was given to somebody else is still to be done. All of it is
   * stored first, with `change`: if that fails, the turns still wait.
   */
  function letGo(tasks: readonly PendingTask[], change?: () => void): void {
    const notes = runInTransaction(() => {
      change?.();
      return tasks.map((task) => {
        forget(task);
        if (task.source?.kind !== 'schedule' && task.source?.kind !== 'work-scan') return null;
        return withdrawal.callOff(task, nameOf(task.employeeId));
      });
    });
    for (const [index, task] of tasks.entries()) {
      withdraw(task, new TurnStoppedError());
      task.resolve();
      announceNote(task.threadId, notes[index]);
    }
  }

  function announceNote(threadId: string, noteId: string | null | undefined): void {
    const companyId = threadsRepo.getById(threadId)?.companyId;
    if (!noteId || !companyId) return;
    try {
      bus.emit({
        type: 'message.persisted',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: { threadId, messageId: noteId },
      });
    } catch (err) {
      console.error(`[orchestrator] a note could not be announced for thread=${threadId}:`, err);
    }
  }

  const isArchived = (companyId: string) => companiesRepo.getById(companyId)?.status === 'archived';

  /** What cannot be stored now is tried again when the queue is next looked at. */
  function tryToEnd(task: PendingTask, end: () => void): void {
    try {
      end();
    } catch (err) {
      console.error(
        `[orchestrator] a queued turn could not be ended, thread=${task.threadId}:`,
        err,
      );
    }
  }

  async function selectNextDispatchable(): Promise<ReadyTurn | null> {
    // A copy, because the queue changes while this waits: turns arrive and are stopped.
    for (const task of [...pending]) {
      if (!pending.includes(task) || slots.controllerOf(task.threadId)) continue;

      const thread = threadsRepo.getById(task.threadId);
      if (!thread) {
        drop(task, new Error(`orchestrator: thread not found: ${task.threadId}`));
        continue;
      }
      const { companyId } = thread;
      if (isArchived(companyId)) {
        if (task.meetingPrompt !== undefined) {
          refuse(task, companyId, new HeldBackError('This workspace is archived.'));
        } else tryToEnd(task, () => dropForArchive(companyId, task));
        continue;
      }
      if (!isNeeded(task)) {
        tryToEnd(task, () => letGo([task]));
        continue;
      }
      const [pauseReason] = pausesOf(task, companyId);
      if (pauseReason && task.meetingPrompt !== undefined) {
        refuse(task, companyId, new HeldBackError(describePause(pauseReason)));
      }
      if (pauseReason) continue;

      const employee = findStaff(employeesRepo, task.employeeId);
      if (!employee) {
        refuse(task, companyId, absenceOf(task.employeeId));
        continue;
      }
      if (employee.companyId !== companyId) {
        drop(
          task,
          new Error(
            `orchestrator: employee ${task.employeeId} does not belong to ` +
              `thread ${task.threadId}'s company`,
          ),
        );
        continue;
      }

      let provider: ResolvedProvider;
      try {
        if (!(await admitByBudget(task, companyId))) continue;
        provider = await resolveProvider(employee);
      } catch (err) {
        refuse(task, companyId, err);
        continue;
      }

      if (shuttingDown) return null;
      // Looked at again: the budget and the provider took a while.
      if (slots.controllerOf(task.threadId) || pausesOf(task, companyId).length > 0) continue;
      if (isArchived(companyId)) continue;
      if (!slots.hasRoomFor(provider.providerKind)) continue;

      if (!dequeue(task)) continue;
      task.heldFor = undefined;
      return { task, companyId, provider };
    }
    return null;
  }

  /** Runs a turn in a slot of its own, and frees the slot when it is over or given up. */
  async function start({ task, companyId, provider }: ReadyTurn): Promise<void> {
    const controller = new AbortController();
    const { signal } = controller;
    const freeSlot = slots.take(task.threadId, provider.providerKind, controller);
    pauses.turnStarted(companyId);
    preparing.set(task, controller);

    let isOpen = false;
    // A run ends itself when it is aborted. A preparation may never end, and nothing waits for it.
    const abandoned = new Promise<never>((_resolve, reject) => {
      const abandon = () => {
        if (!isOpen) reject(signal.reason);
      };
      signal.addEventListener('abort', abandon, { once: true });
    });
    try {
      const outcome = await Promise.race([
        runTurn(task, provider, signal, {
          onCreated: () => forget(task),
          onOpened: () => {
            isOpen = true;
            preparing.delete(task);
            replying.set(task.threadId, task);
            task.onStarted?.();
          },
          onClosed: () => replying.delete(task.threadId),
        }),
        abandoned,
      ]);
      if (outcome === 'ran') task.resolve();
      else if (outcome === 'not-needed') letGo([task]);
      else holdAgain(task, companyId);
    } catch (err) {
      // `runAgent` reports the failure of a run. Before there is one, nobody else does.
      if (preparing.delete(task) && !(err instanceof AppClosingError)) {
        reportRefusedTurn(task, companyId, err);
        if (!shuttingDown) tryToForget(task);
      }
      task.reject(err);
    } finally {
      replying.delete(task.threadId);
      freeSlot();
      pauses.turnFinished(companyId);
      scheduleDispatch();
    }
  }

  /** Back to the front of the queue, which then says what the turn waits for, or refuses it. */
  function holdAgain(task: PendingTask, companyId: string): void {
    preparing.delete(task);
    pending.unshift(task);
    const [pauseReason] = pausesOf(task, companyId);
    if (pauseReason && task.meetingPrompt === undefined) hold(task, companyId, pauseReason);
  }

  function scheduleDispatch(): void {
    if (dispatching || paused || shuttingDown) {
      if (dispatching && !paused && !shuttingDown) {
        dispatchRequested = true;
      }
      return;
    }
    dispatching = true;
    void (async () => {
      try {
        while (!paused && !shuttingDown && slots.hasRoom()) {
          const next = await selectNextDispatchable();
          if (!next) break;
          if (paused || shuttingDown || !slots.hasRoom()) {
            pending.unshift(next.task);
            break;
          }
          void start(next);
        }
      } finally {
        dispatching = false;
        const goesOn = dispatchRequested && slots.hasRoom() && pending.length > 0;
        dispatchRequested = false;
        if (goesOn) scheduleDispatch();
      }
    })();
  }

  /** Lets running turns finish for a moment, then ends them: quitting must not wait for a long answer. */
  async function endRunningTurns(): Promise<void> {
    if (slots.taken === 0) return;
    const idle = slots.idle();
    if (await settlesWithin(idle, shutdownGraceMs)) return;
    for (const controller of slots.controllers()) controller.abort(new AppClosingError());
    if (!(await settlesWithin(idle, SHUTDOWN_ABORT_WAIT_MS))) {
      console.warn(`[orchestrator] ${slots.taken} turn(s) did not end before the app closed`);
    }
  }

  async function enqueuePending(task: Omit<PendingTask, 'resolve' | 'reject'>): Promise<void> {
    const companyId = threadsRepo.getById(task.threadId)?.companyId;
    if (!companyId) throw new Error(`orchestrator: thread not found: ${task.threadId}`);
    if (!employeesRepo.getById(task.employeeId)) throw absenceOf(task.employeeId);
    try {
      remember(task);
    } catch (cause) {
      // Taken on all the same, it would be lost without a word when the app closes.
      const err = new Error(NOT_SAVED_MESSAGE, { cause });
      reportRefusedTurn(task, companyId, err);
      throw err;
    }
    // A turn that is still ending may hand work to a colleague, who then starts next time.
    if (shuttingDown) {
      throw new AppClosingError('orchestrator: cannot enqueue — orchestrator is shutting down');
    }
    return new Promise<void>((resolve, reject) => {
      const queued: PendingTask = { ...task, resolve, reject };
      pending.push(queued);
      const [pauseReason] = pauses.reasonsFor(companyId);
      if (pauseReason && task.meetingPrompt === undefined) {
        hold(queued, companyId, pauseReason);
      }
      scheduleDispatch();
    });
  }

  return {
    enqueueChat(args: EnqueueChatArgs): Promise<void> {
      return enqueuePending({
        kind: 'chat',
        threadId: args.threadId,
        employeeId: args.employeeId,
        messageId: args.userMessageId,
        source: args.source,
        onStarted: args.onStarted,
      });
    },

    enqueueAgentReply(args: EnqueueAgentReplyArgs): Promise<void> {
      return enqueueAgentReply(args);
    },

    runMeetingTurn({ threadId, employeeId, messageId, prompt }: MeetingTurnArgs): Promise<void> {
      return enqueuePending({
        kind: 'agent-reply',
        threadId,
        employeeId,
        messageId,
        meetingPrompt: prompt,
      });
    },

    stopThread(threadId: string): boolean {
      const starting = [...preparing.keys()].find((task) => task.threadId === threadId);
      if (starting) {
        giveUp(starting, new TurnStoppedError());
        return true;
      }
      const controller = slots.controllerOf(threadId);
      if (controller) {
        const isRunning = !controller.signal.aborted;
        controller.abort(new TurnStoppedError());
        return isRunning;
      }
      const waiting = pending.filter((task) => task.threadId === threadId);
      for (const task of waiting) giveUp(task, new TurnStoppedError());
      return waiting.length > 0;
    },

    isReplying: (threadId) => replying.has(threadId),

    listWaiting(threadId: string): WaitingMessage[] {
      return (
        waitingTurns()
          .filter((task) => task.threadId === threadId && task.meetingPrompt === undefined)
          // Ruled out already, although the queue has not come to them yet.
          .filter((task) => findStaff(employeesRepo, task.employeeId) && isNeeded(task))
          .map(({ messageId, employeeId, heldFor }) => ({
            messageId,
            heldBecause: heldFor ? describeHold(heldFor, nameOf(employeeId)) : null,
          }))
      );
    },

    pause(): void {
      paused = true;
    },

    resume(): void {
      if (shuttingDown) return;
      paused = false;
      scheduleDispatch();
    },

    pauseCompany(companyId: string, reason: PauseReason = 'meeting'): Promise<void> {
      pauses.pause(companyId, reason);
      return pauses.drained(companyId);
    },

    resumeCompany(companyId: string, reason: PauseReason = 'meeting'): void {
      pauses.resume(companyId, reason);
    },

    isCompanyPaused(companyId: string, reason?: PauseReason): boolean {
      const reasons = pauses.reasonsFor(companyId);
      return reason ? reasons.includes(reason) : reasons.length > 0;
    },

    restoreCompanyPause(companyId: string, reasons: readonly PauseReason[]): void {
      pauses.restore(companyId, reasons);
    },

    retryHeldTurns: scheduleDispatch,

    dropQueuedTurns(companyId: string): void {
      for (const task of waitingTurns()) {
        if (threadsRepo.getById(task.threadId)?.companyId !== companyId) continue;
        dropForArchive(companyId, task);
      }
    },

    callOff(what: CalledOff, change?: () => void): void {
      const isMeant = (task: PendingTask) => isCalledOffBy(what, task, payingTicketOf(task));
      letGo(waitingTurns().filter(isMeant), change);
    },

    shutdown(): Promise<void> {
      if (shutdownPromise) return shutdownPromise;
      shuttingDown = true;
      paused = true;
      for (const task of [...pending]) {
        drop(task, new AppClosingError());
      }
      shutdownPromise = endRunningTurns();
      return shutdownPromise;
    },

    updateConcurrency(args: UpdateConcurrencyArgs): void {
      slots.resize(args);
      if (!paused && !shuttingDown) scheduleDispatch();
    },

    get bus() {
      return bus;
    },
  };
}

// Proactive dispatcher helper for proactive work execution
export { createProactiveDispatcher } from './proactive-dispatch.js';
