/**
 * What the orchestrator offers, and what it needs from the rest of the app.
 *
 * Repositories are narrowed to the methods it uses, and prompts, providers and
 * tools come in as functions, so that a turn can be tested without a database,
 * a file system or a keychain.
 */

import type { ProviderStreamFn } from '@team-x/provider-router';
import type { ApprovalItemStatus, PauseReason, WaitingMessage } from '@team-x/shared-types';

import type { CompanyRow } from '../db/repos/companies.js';
import type { EmployeeRow } from '../db/repos/employees.js';
import type { AppendMessageInput, MessageRow } from '../db/repos/messages.js';
import type { FinishRunInput, StartRunInput } from '../db/repos/runs.js';
import type { GetOrCreateEmployeeDmThreadInput, ThreadRow } from '../db/repos/threads.js';
import type { TicketOpening } from '../db/repos/tickets.js';
import type { TurnRequestsRepo, TurnSource } from '../db/repos/turn-requests.js';
import type { ContextAssemblerService } from '../services/context-assembler-service.js';
import type { ContextPackerService } from '../services/context-packer-service.js';
import type { ModelInstead } from '../services/provider-factory.js';
import type { RunCheckpointService } from '../services/run-checkpoint-service.js';
import type { ThreadDigestService } from '../services/thread-digest-service.js';
import type { ResolveToolAccess } from '../services/tool-permissions.js';

import type { EventBus } from './event-bus.js';
import type { CostCalculator } from './turn-bill.js';

// ---------------------------------------------------------------------------
// Repo shapes
// ---------------------------------------------------------------------------

/**
 * Narrowed repo interfaces. Each one declares exactly the methods the
 * orchestrator actually uses. The real `createXRepo(db)` return values
 * satisfy these via structural typing with no casts required.
 */
export interface OrchestratorMessagesRepo {
  append(input: AppendMessageInput): string;
  getById(id: string): MessageRow | null;
  updateContent(id: string, content: string): void;
  listByThread(threadId: string): MessageRow[];
  /** Without what was called off for this reader. */
  listStanding(threadId: string, readerId: string): MessageRow[];
  withdraw(messageId: string, readerId: string | null): void;
  reinstate(messageId: string): void;
}

export interface OrchestratorRunsRepo {
  start(input: StartRunInput): string;
  finish(id: string, input: FinishRunInput): void;
}

export interface OrchestratorEmployeesRepo {
  getById(id: string): EmployeeRow | null;
  listByCompany(companyId: string): EmployeeRow[];
}

export interface OrchestratorCompaniesRepo {
  getById(id: string): CompanyRow | null;
  setStatus(id: string, status: string): void;
}

export interface OrchestratorThreadsRepo {
  getById(id: string): ThreadRow | null;
  create(input: { companyId: string; kind: 'ticket'; createdBy: string; subject?: string }): string;
  addMember(input: {
    threadId: string;
    memberId: string;
    memberKind: 'user' | 'employee';
    roleInThread?: string;
  }): void;
  listMembers(threadId: string): Array<{
    threadId: string;
    memberId: string;
    memberKind: string;
    roleInThread: string | null;
  }>;
  getOrCreateEmployeeDmThread(input: GetOrCreateEmployeeDmThreadInput): string;
  updateLastMessageAt(threadId: string, timestamp: number): void;
}

export interface OrchestratorTicketsRepo {
  create(input: {
    companyId: string;
    title: string;
    description?: string;
    priority?: string;
    status?: string;
    assigneeId?: string | null;
    reporterId: string;
    reporterKind?: string;
    labelsJson?: string;
    dependenciesJson?: string;
    slaHours?: number | null;
    dueAt?: number | null;
    threadId?: string | null;
    closedAt?: number | null;
  }): string;
  getById(id: string): {
    id: string;
    companyId: string;
    title: string;
    description: string;
    status: string;
    assigneeId: string | null;
    threadId: string | null;
    closedAt: number | null;
  } | null;
  getByThreadId(threadId: string): {
    id: string;
    companyId: string;
    assigneeId: string | null;
    status: string;
    closedAt: number | null;
  } | null;
  assign(id: string, assigneeId: string): void;
  setThreadId(id: string, threadId: string): void;
  wasRemoved(ticketId: string, employeeId: string): boolean;
  recordOpening(opening: TicketOpening): void;
  getOpening(ticketId: string): TicketOpening | null;
}

export interface OrchestratorScheduleItemsRepo {
  getById(id: string): {
    title: string;
    description: string;
    status: string;
    assigneeId: string | null;
    startsAt: number;
    ticketId: string | null;
  } | null;
}

// ---------------------------------------------------------------------------
// Injection contracts
// ---------------------------------------------------------------------------

/**
 * Resolver that turns an employee + company pair into a rendered system
 * prompt. The production implementation (wired in `main/index.ts`):
 *
 *   1. Renders the employee's `role.md` via the role loader
 *      (`roleLoader.resolveSystemPrompt` — role-pack lookup, parse, and
 *      company template-var substitution),
 *   2. Appends the employee's installed skills bundle when non-empty,
 *   3. Appends the execution policy (`appendExecutionPolicy`).
 *
 * Returning a pre-rendered string keeps `runAgent` free of disk and
 * role-pack concerns.
 */
export type ResolveSystemPrompt = (args: {
  employee: EmployeeRow;
  company: CompanyRow;
  threadId: string;
}) => Promise<string>;

/**
 * Resolver that picks a provider + model for a given employee. Production
 * wires the runtime-profile provider service (`main/index.ts`): an enabled
 * runtime profile bound to the employee wins, otherwise the provider
 * factory resolves the employee's configured provider from the registry,
 * applying the privacy-tier rule and loading API keys from the keychain.
 * Test mode wires a canned stream; unit tests inject a stub async generator.
 */
export type ResolveProvider = (
  employee: EmployeeRow,
  instead?: ModelInstead,
) => Promise<ResolvedProvider>;

export interface ResolvedProvider {
  providerName: string;
  providerKind?: string;
  model: string;
  stream: ProviderStreamFn;
  /** The runtime profile it goes through, whose budget pays for the call. */
  runtimeProfileId?: string | null;
}

/**
 * Resolver that builds AI SDK tools for an agent turn. The real
 * implementation converts MCP tools (filtered by the employee's
 * tools_allowed/denied) into AI SDK tool objects with `execute`
 * callbacks wired to `McpHost.callTool()`.
 *
 * `getRunId` is a getter the caller uses inside execute callbacks to
 * retrieve the runId that `runAgent` creates at the start of the turn.
 * It's a getter (not a value) because tool definitions are built
 * before runAgent creates the run row.
 *
 * Returns null when no tools are available for this employee/company.
 */
export type ResolveTools = (args: {
  employee: EmployeeRow;
  company: CompanyRow;
  getRunId: () => string;
}) => Promise<{ tools: Record<string, unknown>; maxSteps: number } | null>;

/**
 * Resolve the host directory that execution tools should expose to an
 * employee. Returning null preserves the per-employee Team-X runtime
 * workspace fallback.
 */
export type ResolveExecutionWorkspace = (args: {
  employee: EmployeeRow;
  company: CompanyRow;
}) => string | null | undefined;

// ---------------------------------------------------------------------------
// Public Orchestrator interface
// ---------------------------------------------------------------------------

export interface EnqueueChatArgs {
  threadId: string;
  employeeId: string;
  /**
   * The id of the user message that just triggered this turn. The
   * orchestrator does NOT re-insert it — the IPC handler already did
   * that before calling enqueueChat (see T33). This field exists so
   * downstream consumers (work.failed payloads, future retry logic)
   * can correlate a failed turn back to the triggering user message.
   */
  userMessageId: string;
  /** What the turn is for, when that can be called off while it waits. */
  source?: TurnSource;
  /** Called once its run is open. A turn that nobody needs any more ends without it. */
  onStarted?: () => void;
}

export interface EnqueueAgentReplyArgs {
  threadId: string;
  employeeId: string;
  /** The id of the agent message that triggered this reply. */
  triggerMessageId: string;
  source?: TurnSource;
}

/**
 * What no longer needs a turn: a schedule entry, somebody's part in a
 * conversation, a ticket for whoever had it until now, or all that waits for a ticket
 * which is finished.
 */
export type CalledOff =
  | { scheduleItemId: string }
  | { threadId: string; employeeId: string }
  | { assignedTicketId: string }
  | { finishedTicket: { id: string; threadId: string | null } };

export interface MeetingTurnArgs {
  threadId: string;
  employeeId: string;
  /** The message the round answers: the agenda, or an interjection. */
  messageId: string;
  /** All the attendee reads: the agenda, what was said, and what to do now. */
  prompt: string;
}

export interface Orchestrator {
  /**
   * Queue a chat turn for the given employee. Returns a Promise that
   * resolves when the turn has fully completed (assistant message
   * persisted, runs row closed, `work.completed` emitted) or is no longer
   * needed, or rejects if the provider errors out, a lookup fails, the
   * request cannot be stored, or the orchestrator is in shutdown.
   */
  enqueueChat(args: EnqueueChatArgs): Promise<void>;

  /**
   * Queue an agent-initiated reply turn. Used by the built-in
   * `send_message_to_colleague` tool: after agent A sends a message
   * to agent B, the orchestrator enqueues a turn for B on the same
   * thread. The history mapping is role-relative: B's own messages
   * map to `assistant`, all other messages map to `user`.
   */
  enqueueAgentReply(args: EnqueueAgentReplyArgs): Promise<void>;

  /**
   * One attendee speaks in a meeting, without tools. The pause of the meeting
   * itself does not hold it. Whatever else would (a budget, a person's pause)
   * makes it fail at once: a meeting does not wait.
   */
  runMeetingTurn(args: MeetingTurnArgs): Promise<void>;

  /**
   * Stops the turn that runs in a thread; what waits behind it goes on. When none
   * runs, gives up everything that waits. False when there was nothing to stop.
   */
  stopThread(threadId: string): boolean;

  /** What waits for an answer in a thread, oldest first, until its run starts. */
  listWaiting(threadId: string): WaitingMessage[];

  /** Whether a reply is being written in a thread: its run is open, and an event will say when it ends. */
  isReplying(threadId: string): boolean;

  /** Stop dispatching new work. In-flight turns continue to completion. */
  pause(): void;

  /** Resume dispatching. */
  resume(): void;

  /**
   * Start no new work in one company, for this reason (a meeting unless said
   * otherwise). The pause holds as soon as this returns; the promise resolves
   * when the turns that were already running have ended. A caller inside such a
   * turn must not await it.
   */
  pauseCompany(companyId: string, reason?: PauseReason): Promise<void>;

  /** End one reason. Work goes on when no other reason holds. */
  resumeCompany(companyId: string, reason?: PauseReason): void;

  /** Whether a company starts no new work, for this reason or, without one, for any. */
  isCompanyPaused(companyId: string, reason?: PauseReason): boolean;

  /** Take over the reasons that held before a restart. */
  restoreCompanyPause(companyId: string, reasons: readonly PauseReason[]): void;

  /** Look again at the turns that wait for a budget decision. */
  retryHeldTurns(): void;

  /** Give up every turn that waits in a workspace. One that runs goes on to its end. */
  dropQueuedTurns(companyId: string): void;

  /**
   * End the turns that wait for something a person has called off. One that runs goes on.
   * `change` is what else that means for the records: all of it is stored, or nothing.
   */
  callOff(what: CalledOff, change?: () => void): void;

  /**
   * Stop for good: refuse new turns, give the running ones a moment to finish,
   * then abort them. Later calls return the same promise.
   */
  shutdown(): Promise<void>;

  /** Apply updated runtime concurrency settings to future dispatches. */
  updateConcurrency(args: UpdateConcurrencyArgs): void;

  /**
   * Escape hatch for main-process wiring that wants to subscribe to the
   * bus (for forwarding events to the renderer). Tests use this directly
   * too.
   */
  readonly bus: EventBus;
}

export interface UpdateConcurrencyArgs {
  slots?: number;
  providerCaps?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

export interface BuildOrchestratorOptions {
  bus: EventBus;
  messagesRepo: OrchestratorMessagesRepo;
  runsRepo: OrchestratorRunsRepo;
  budgetGovernance?: {
    assertExecutionAllowed?(input: {
      companyId: string;
      employeeId?: string | null;
      routineId?: string | null;
      /** The conversation, which may be about a ticket that a routine pays for. */
      threadId?: string | null;
      /** That ticket, when the conversation is about something else. */
      ticketId?: string | null;
      runtimeProfileId?: string | null;
      executionKind: 'routine' | 'agentic' | 'copilot';
    }): Promise<{
      allowed: boolean;
      policy: { id: string } | null;
      reason: string | null;
      approvalItem: {
        id: string;
        status: ApprovalItemStatus;
      } | null;
    }>;
    recordRunSpend(runId: string): Promise<void>;
  };
  employeesRepo: OrchestratorEmployeesRepo;
  companiesRepo: OrchestratorCompaniesRepo;
  threadsRepo: OrchestratorThreadsRepo;
  ticketsRepo?: OrchestratorTicketsRepo;
  /** Tells whether a turn for a schedule entry is still wanted. */
  scheduleItemsRepo?: OrchestratorScheduleItemsRepo;
  /** Keeps the queue for the next start, should the app close on it. */
  turnRequestsRepo: Pick<TurnRequestsRepo, 'add' | 'remove'>;
  /** Stores all that `work` writes, or, when it throws, nothing of it. */
  runInTransaction: <T>(work: () => T) => T;
  calcCost: CostCalculator;
  resolveSystemPrompt: ResolveSystemPrompt;
  resolveProvider: ResolveProvider;
  /** Optional — when absent, agents have no tool access. */
  resolveTools?: ResolveTools;
  /** Whether a workspace may start work on its own. Without it, it always may. */
  isProactiveEnabled?: (companyId: string) => boolean;
  resolveExecutionWorkspace?: ResolveExecutionWorkspace;
  /** Without it the tools for files, commands and the web are not offered. */
  resolveToolAccess?: ResolveToolAccess;
  vaultService?: {
    store(
      companyId: string,
      sourcePath: string,
      uploadedBy: string,
      tags?: string[],
      uploadedByKind?: 'user' | 'employee' | 'system',
    ): Promise<string>;
  };
  contextAssemblerService?: Pick<ContextAssemblerService, 'assembleThreadContext'>;
  contextPackerService?: Pick<ContextPackerService, 'packContext'>;
  threadDigestService?: Pick<ThreadDigestService, 'getLatest' | 'shouldRefresh' | 'upsertDigest'>;
  runCheckpointService?: Pick<
    RunCheckpointService,
    'getLatest' | 'createCheckpoint' | 'dropApprovalCheckpoints' | 'reviseApprovalCheckpoints'
  >;
  /** Static pack budget; superseded per turn by `getContextMemorySettings`. */
  contextTargetTokenBudget?: number;
  /** Static recent-turn window; superseded per turn by `getContextMemorySettings`. */
  contextRecentTurnLimit?: number;
  /**
   * Settings → Memory snapshot, read at the start of every turn's context
   * preparation so a change applies to the next turn without a restart.
   * The composition root maps `settingsRepo.getMemory()` here. A field the
   * getter omits falls back to the static option above, then to the
   * assembler/packer defaults.
   */
  getContextMemorySettings?: () => {
    targetTokenBudget?: number;
    recentTurnLimit?: number;
  };
  /**
   * Concurrent dispatch cap. The composition root passes the
   * `orchestrator_slots` setting (defaulting to the hardware-derived
   * runtime strategy); `updateConcurrency` applies later changes.
   */
  slots: number;
  /** Optional per-provider-kind concurrent dispatch caps. */
  providerCaps?: Record<string, number>;
  /** Optional clock injection for tests. Passed through to runAgent. */
  now?: () => number;
  runTimeoutMs?: number;
  runIdleTimeoutMs?: number;
  /** How long `shutdown` lets running turns finish before it aborts them. */
  shutdownGraceMs?: number;
  /** Electron userData path — used by execution tools for workspace isolation. */
  userDataDir?: string;
}
