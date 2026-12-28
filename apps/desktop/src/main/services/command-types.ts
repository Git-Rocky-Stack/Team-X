/** The command palette's contract: what `command.*` answers, and the handlers it calls. */

import type {
  IntentClassifier,
  IntentName,
  NluContext,
  ResolvedEntity,
  SlotFiller,
} from '@team-x/intelligence';
import type { DashboardEvent } from '@team-x/shared-types';

import type { CommandHistoryRepo } from '../db/repos/command-history.js';

import type { NameSources } from './command-summaries.js';

export interface PendingParse {
  intent: IntentName;
  /** Partial entity map — may be empty for clarification pending a pick. */
  entities: Record<string, string>;
  rawText: string;
  /** ISO-8601 UTC timestamp of the classify-then-fill pipeline run. */
  classifiedAt: string;
}

export type ParseResult =
  | {
      kind: 'ready';
      intent: IntentName;
      entities: Record<string, string>;
      summary?: string;
    }
  | {
      kind: 'needs_clarification';
      missing: string;
      prompt: string;
      options?: string[];
      /** The id behind each option, in the same order. A choice goes back as `chosenIds`. */
      optionIds?: string[];
      /** What tells an option from others of the same name, in the same order; empty if its name is the only one. */
      optionDetails?: string[];
      /** The words of the command that matched every option, as the classifier read them. */
      ambiguousWords?: string;
      pending: PendingParse;
    }
  | {
      kind: 'needs_confirmation';
      intent: IntentName;
      entities: Record<string, string>;
      summary: string;
      pending: PendingParse;
    };

export interface ExecuteRequest {
  intent: IntentName;
  entities: Record<string, string>;
  /** Required-true for destructive intents (fire, close, reopen, end, promote). */
  confirmed?: boolean;
  /**
   * Bypass confirmation gate entirely (M32 T5 — M33 Copilot prep).
   * Trusted callers (Copilot Conversations thread continuation) set
   * this to skip the write-side gate without a confirm dialog.
   */
  skipConfirmation?: boolean;
  companyId: string;
  /** Defaults to 'user' (Rocky). Flows into `command.executed.actorId`. */
  actorId?: string;
  /** Original user text — optional but preserved in history for replay / audit. */
  rawText?: string;
}

export type ExecuteResult =
  | {
      kind: 'ok';
      intent: IntentName;
      resultId?: string | number;
      summary: string;
      /**
       * Agentic-loop run id for the `complex_request` intent (M31 T4).
       *
       * Populated only when the dispatcher started an agentic loop via
       * `CommandHandlers.agenticLoopStart`. Undefined for every other
       * intent. Mirrored structurally on `IpcExecuteResult` in
       * `@team-x/shared-types` so the renderer can subscribe to live
       * `agent.step` events and jump to the system-agent thread on
       * completion.
       */
      runId?: string;
      /**
       * System-agent DM thread id paired with `runId`. Same gating
       * conditions apply — only populated for `complex_request`.
       */
      threadId?: string;
    }
  | { kind: 'needs_confirmation'; summary: string; gateKind?: 'destructive' | 'write-side' }
  | {
      kind: 'error';
      code: 'missing_entity' | 'destructive_not_confirmed' | 'handler_error' | 'unknown_intent';
      message: string;
    };

export interface CommandHistoryEntry {
  id: string;
  text: string;
  intent: IntentName;
  entities: Record<string, string>;
  executedAt: string;
  outcome: 'ok' | 'error';
  resultId?: string | number;
  companyId: string;
  actorId: string;
}

export interface SuggestItem {
  text: string;
  intent?: IntentName;
}

/**
 * Handler dependencies. Every method matches the existing signature of
 * the corresponding registered IPC handler in `createIpcHandlers`.
 * A command whose optional handler is not wired answers `handler_error`.
 */
export interface CommandHandlers extends NameSources {
  employeesList(req: { companyId: string }): Promise<
    { id: string; name: string; title?: string; status?: string }[]
  >;
  employeesCreate(req: {
    companyId: string;
    roleId: string;
    name: string;
    managerId?: string;
  }): Promise<{ employeeId: string }>;

  employeesFire?(req: { employeeId: string }): Promise<void>;
  employeesPromote?(req: { employeeId: string; roleId: string; newLevel: string }): Promise<void>;

  /**
   * Start the agentic loop for a `complex_request` intent (M31 T4).
   *
   * Wired by the composition root to `AgenticLoopService.start()`.
   * Kept optional so existing tests (and any host that hasn't built an
   * `AgenticLoopService` yet) still typecheck — the dispatcher guards
   * for absence and returns `handler_error` with a clear message,
   * mirroring the `employeesFire` / `employeesPromote` pattern above.
   *
   * Returns synchronously with `{ runId, threadId }`; the loop runs
   * in the background on the main process, streaming `agent.step`
   * events over the bus. Callers flow `runId`/`threadId` back to the
   * renderer via `ExecuteResult`.
   */
  agenticLoopStart?(req: {
    companyId: string;
    text: string;
    actorId?: string;
  }): Promise<{ runId: string; threadId: string }>;

  ticketsAssign(req: { ticketId: string; assigneeId: string }): Promise<void>;
  ticketsCreate(req: {
    companyId: string;
    title: string;
    description?: string;
    priority?: string;
    assigneeId?: string;
  }): Promise<{ ticketId: string }>;
  ticketsClose(req: { ticketId: string }): Promise<void>;
  ticketsReopen(req: { ticketId: string }): Promise<void>;

  projectsCreate(req: {
    companyId: string;
    title: string;
    description?: string;
  }): Promise<{ projectId: string }>;

  goalsCreate(req: {
    companyId: string;
    title: string;
    description?: string;
    targetDate?: number | null;
  }): Promise<{ goalId: string }>;

  meetingsCall(req: {
    companyId: string;
    chairId: string;
    attendeeIds: string[];
    agenda: string;
  }): Promise<{ meetingId: string; threadId: string }>;
  meetingsEnd(req: { meetingId: string }): Promise<unknown>;

  vaultSearch(req: {
    companyId: string;
    query: string;
  }): Promise<Array<{ id?: string; originalName?: string; rank?: number }>>;
}

export interface CommandEventBus {
  emit<T>(input: {
    type: 'command.executed';
    companyId: string;
    actorId: string;
    actorKind: 'user' | 'employee' | 'system';
    payload: T;
  }): DashboardEvent<T>;
}

export interface CommandEntityResolver {
  resolveEmployee(name: string, companyId: string): Promise<ResolvedEntity<unknown>>;
  resolveTicket(ref: string, companyId: string): Promise<ResolvedEntity<unknown>>;
  resolveVaultFile(query: string, companyId: string): Promise<ResolvedEntity<unknown>>;
  resolveRole(query: string): Promise<ResolvedEntity<unknown>>;
  resolveMeeting(query: string, companyId: string): Promise<ResolvedEntity<unknown>>;
  resolveActiveMeeting(companyId: string): Promise<ResolvedEntity<unknown>>;
}

export interface CommandServiceDeps {
  classifier: IntentClassifier;
  resolver: CommandEntityResolver;
  slotFiller: SlotFiller;
  handlers: CommandHandlers;
  historyRepo: CommandHistoryRepo;
  bus: CommandEventBus;
  /** Default company id when `parse`/`suggest` is called without context. */
  defaultCompanyId?: string;
  /** Override timestamp for deterministic tests. */
  now?: () => Date;
  /** Override id factory for deterministic tests. */
  newId?: () => string;
  /** Optional logger — falls back to console. */
  logger?: {
    error: (msg: string, err: unknown) => void;
    info?: (msg: string, ...args: unknown[]) => void;
  };
}

export interface ParseContext extends NluContext {
  /** Ids of the options already chosen for this text, so it is not asked about them again. */
  chosenIds?: readonly string[];
}

export interface CommandService {
  parse(text: string, context: ParseContext): Promise<ParseResult>;
  execute(req: ExecuteRequest): Promise<ExecuteResult>;
  history(limit?: number, companyId?: string): Promise<CommandHistoryEntry[]>;
  suggest(partial: string, context: NluContext): Promise<SuggestItem[]>;
  /** Lifecycle hook called from the composition root before orchestrator drain. */
  stop(): void;
}

/** Max history rows retained per company (FIFO). */
export const COMMAND_HISTORY_CAP = 20;
