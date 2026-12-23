/**
 * Orchestrator facade — the single public surface the IPC layer talks to.
 *
 * Composes:
 *
 *   - the event bus (T28) for dashboard fan-out,
 *   - the in-module dispatcher below (`pending` + `scheduleDispatch`) for
 *     concurrency-capped FIFO dispatch,
 *   - `runAgent` (T30) for the actual LLM turn.
 *
 * The dispatcher is defined here rather than in a standalone queue module.
 * It is not a generic semaphore: admission depends on per-thread, per-provider
 * and per-company in-flight accounting plus budget admission, all of which
 * read state that lives in this closure. A previous standalone
 * `orchestrator/queue.ts` duplicated only the generic slot/pause/drain half,
 * was never imported by this file, and was deleted as an orphan.
 *
 * Everything above this file (IPC handlers in T33, preload bridge in T34,
 * the renderer) consumes only the `Orchestrator` interface below. Nothing
 * above reaches into the event bus or the dispatcher directly — the facade is
 * the invariant boundary.
 *
 * Design decisions worth pinning:
 *
 * 1. All per-turn lookups happen INSIDE the queued task, not at
 *    `enqueueChat` call time. That keeps the pause/drain semantics of
 *    the dispatcher clean: a paused orchestrator genuinely does nothing,
 *    including no disk reads and no provider picks. It also means
 *    enqueueChat returns immediately and never waits on disk I/O.
 *
 * 2. `resolveSystemPrompt` and `resolveProvider` are injected async
 *    callbacks, not inlined logic. The composition root (`main/index.ts`)
 *    supplies the real ones: the role loader + installed-skills bundle +
 *    execution policy for the prompt, and the runtime-profile provider
 *    service (provider registry + keychain secrets) for the provider.
 *    Keeping them as injection points means this module and its tests
 *    stay deterministic and have zero dependency on the filesystem or
 *    the keychain.
 *
 * 3. Repos are narrowed to structural interfaces rather than importing
 *    the full `createXRepo` return types. Same rationale as
 *    `EventsRepoLike` on the event bus: avoids leaking
 *    `BaseSQLiteDatabase` generics into the orchestrator layer, and
 *    lets tests hand-roll fakes when needed.
 *
 * 4. `shutdown` is a latch. Once called, `enqueueChat` rejects
 *    synchronously on subsequent calls — no silent drop, no half-state.
 *    The latch flips BEFORE draining so any work enqueued during the
 *    drain window is rejected cleanly.
 *
 * 5. Phase 1 history mapping assumes DM threads (one user + one
 *    employee). `author_kind === 'employee'` maps to `assistant` role
 *    in the provider stream. Phase 2 multi-employee meetings will
 *    need richer mapping (e.g. name-prefixed assistant turns); that's
 *    a meeting-primitive concern, not a Phase 1 one.
 */

import type { ProviderStreamFn, StreamMessage } from '@team-x/provider-router';
import type {
  AuthorKind,
  RunCheckpointResumableKind,
  RunCheckpointResumeOrigin,
} from '@team-x/shared-types';
import {
  MEMORY_TARGET_TOKEN_BUDGET_OPTIONS,
  RUN_CHECKPOINT_RESUMABLE_KINDS,
} from '@team-x/shared-types';

import { HUMAN_USER_ID } from '../db/human-user.js';
import type { CompanyRow } from '../db/repos/companies.js';
import type { EmployeeRow } from '../db/repos/employees.js';
import type { AppendMessageInput, MessageRow } from '../db/repos/messages.js';
import type { FinishRunInput, StartRunInput } from '../db/repos/runs.js';
import type { GetOrCreateEmployeeDmThreadInput, ThreadRow } from '../db/repos/threads.js';

import {
  type EnqueueAgentReplyFn,
  type MaterializeColleagueAssignmentInput,
  buildBuiltInTools,
} from './built-in-tools.js';
import type { EventBus } from './event-bus.js';
import { type CostCalculator, runAgent } from './run-agent.js';
import { markWorkFailureReported } from './work-failure-reports.js';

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
  updateContent(id: string, content: string): void;
  listByThread(threadId: string): MessageRow[];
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
    assigneeId: string | null;
    threadId: string | null;
  } | null;
  getByThreadId(threadId: string): {
    id: string;
    companyId: string;
    assigneeId: string | null;
  } | null;
  assign(id: string, assigneeId: string): void;
  setThreadId(id: string, threadId: string): void;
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
export type ResolveProvider = (employee: EmployeeRow) => Promise<{
  providerName: string;
  providerKind?: string;
  model: string;
  stream: ProviderStreamFn;
}>;

/**
 * Resolver that builds AI SDK tools for an agent turn. The real
 * implementation converts MCP tools (filtered by the employee's
 * tools_allowed/denied) into AI SDK `CoreTool` objects with `execute`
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
}

export interface EnqueueAgentReplyArgs {
  threadId: string;
  employeeId: string;
  /** The id of the agent message that triggered this reply. */
  triggerMessageId: string;
}

export interface Orchestrator {
  /**
   * Queue a chat turn for the given employee. Returns a Promise that
   * resolves when the turn has fully completed (assistant message
   * persisted, runs row closed, `work.completed` emitted), or rejects
   * if the provider errors out, a lookup fails, or the orchestrator is
   * in shutdown.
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

  /** Best-effort cancel for the active turn on a thread. */
  stopThread(threadId: string): boolean;

  /** Stop dispatching new work. In-flight turns continue to completion. */
  pause(): void;

  /** Resume dispatching. */
  resume(): void;

  /**
   * Pause dispatch for a single company — used by the meeting primitive.
   * Sets company.status to 'meeting' in the DB and blocks new work for
   * that company. In-flight turns for the company continue to completion.
   * Returns a Promise that resolves when all in-flight work for the
   * company has drained.
   */
  pauseCompany(companyId: string): Promise<void>;

  /**
   * Resume dispatch for a previously paused company. Sets company.status
   * back to 'running' in the DB and allows new work to proceed.
   * No-op if the company is not paused.
   */
  resumeCompany(companyId: string): void;

  /** Whether a specific company is currently paused (in a meeting). */
  isCompanyPaused(companyId: string): boolean;

  /**
   * Gracefully stop: pause the queue, await every in-flight turn, then
   * reject any subsequent `enqueueChat` calls. Safe to call multiple
   * times — second and later calls return the same drain promise.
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
      executionKind: 'routine' | 'agentic' | 'copilot';
    }): Promise<{
      allowed: boolean;
      policy: { id: string } | null;
      reason: string | null;
      approvalItem: {
        id: string;
        status: 'pending' | 'approved' | 'denied' | 'dismissed';
      } | null;
    }>;
    recordRunSpend(runId: string): Promise<void>;
  };
  employeesRepo: OrchestratorEmployeesRepo;
  companiesRepo: OrchestratorCompaniesRepo;
  threadsRepo: OrchestratorThreadsRepo;
  ticketsRepo?: OrchestratorTicketsRepo;
  calcCost: CostCalculator;
  resolveSystemPrompt: ResolveSystemPrompt;
  resolveProvider: ResolveProvider;
  /** Optional — when absent, agents have no tool access. */
  resolveTools?: ResolveTools;
  resolveExecutionWorkspace?: ResolveExecutionWorkspace;
  vaultService?: {
    store(
      companyId: string,
      sourcePath: string,
      uploadedBy: string,
      tags?: string[],
      uploadedByKind?: 'user' | 'employee' | 'system',
    ): Promise<string>;
  };
  contextAssemblerService?: {
    assembleThreadContext(input: {
      companyId: string;
      threadId: string;
      employeeId?: string | null;
      recentTurnLimit?: number;
    }): Promise<{
      companyId: string;
      threadId: string;
      generatedAt: number;
      recentTurns: Array<{
        messageId: string | null;
        role: 'system' | 'user' | 'assistant';
        authorId: string;
        authorKind: AuthorKind;
        content: string;
        createdAt: number;
        estimatedTokens: number;
      }>;
      blocks: Array<{
        id: string;
        kind:
          | 'ticket'
          | 'digest'
          | 'checkpoint'
          | 'project'
          | 'goal'
          | 'approval'
          | 'company'
          | 'routine'
          | 'artifact'
          | 'retrieval';
        priority: 'critical' | 'high' | 'medium' | 'low';
        title: string;
        body: string;
        estimatedTokens: number;
        sourceRefId: string | null;
        sourceLabel: string | null;
        metadata: Record<string, unknown>;
      }>;
      retrievalQueries: string[];
    }>;
  };
  contextPackerService?: {
    packContext(input: {
      context: Awaited<
        ReturnType<
          NonNullable<BuildOrchestratorOptions['contextAssemblerService']>['assembleThreadContext']
        >
      >;
      targetTokenBudget?: number;
    }): {
      companyId: string;
      threadId: string;
      generatedAt: number;
      targetTokenBudget: number;
      usedTokens: number;
      recentTurnTokens: number;
      blockTokens: number;
      retrievalTokens: number;
      packedTurns: Array<{
        messageId: string | null;
        role: 'system' | 'user' | 'assistant';
        authorId: string;
        authorKind: AuthorKind;
        content: string;
        createdAt: number;
        estimatedTokens: number;
        truncated: boolean;
      }>;
      systemAddendum: string;
      includedBlocks: Array<{
        id: string;
        kind:
          | 'ticket'
          | 'digest'
          | 'checkpoint'
          | 'project'
          | 'goal'
          | 'approval'
          | 'company'
          | 'routine'
          | 'artifact'
          | 'retrieval';
        priority: 'critical' | 'high' | 'medium' | 'low';
        title: string;
        body: string;
        estimatedTokens: number;
        sourceRefId: string | null;
        sourceLabel: string | null;
        metadata: Record<string, unknown>;
        renderedText: string;
        tokenCount: number;
        truncated: boolean;
      }>;
      droppedBlocks: Array<{
        blockId: string;
        kind:
          | 'ticket'
          | 'digest'
          | 'checkpoint'
          | 'project'
          | 'goal'
          | 'approval'
          | 'company'
          | 'routine'
          | 'artifact'
          | 'retrieval';
        priority: 'critical' | 'high' | 'medium' | 'low';
        estimatedTokens: number;
        reason: 'budget' | 'category-cap';
      }>;
      retrievalQueries: string[];
      resumeOrigin: RunCheckpointResumeOrigin | null;
    };
  };
  threadDigestService?: {
    getLatest(input: { companyId: string; threadId: string }): {
      pinnedFacts: Array<{ id: string; fact: string; sourceMessageId: string | null }>;
    } | null;
    shouldRefresh(input: {
      companyId: string;
      threadId: string;
      refreshThreshold?: number;
    }): boolean;
    upsertDigest(input: {
      companyId: string;
      threadId: string;
      summary: string;
      pinnedFacts?: Array<{ id: string; fact: string; sourceMessageId: string | null }>;
      lastSummarizedMessageId?: string | null;
      estimatedTokens?: number;
      freshness?: 'fresh' | 'stale' | 'degraded';
    }): unknown;
  };
  runCheckpointService?: {
    getLatest(input: { companyId: string; threadId: string }): {
      id: string;
      checkpointKind: RunCheckpointResumableKind | 'manual' | 'completion' | 'routine-completed';
      createdAt: number;
    } | null;
    createCheckpoint(input: {
      companyId: string;
      threadId: string;
      runId?: string | null;
      employeeId?: string | null;
      checkpointKind:
        | 'manual'
        | 'completion'
        | 'stopped'
        | 'timeout'
        | 'approval-blocked'
        | 'budget-blocked'
        | 'routine-completed';
      objective?: string | null;
      progressSummary: string;
      blockers?: Array<{
        kind:
          | 'approval'
          | 'budget'
          | 'authority'
          | 'provider'
          | 'dependency'
          | 'operator'
          | 'other';
        refId: string | null;
        summary: string;
      }>;
      nextAction?: string | null;
      activeArtifactRefs?: string[];
      unresolvedApprovalRefs?: string[];
      resumeOrigin?: RunCheckpointResumeOrigin | null;
      createdAt?: number;
    }): unknown;
  };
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
  /** Electron userData path — used by execution tools for workspace isolation. */
  userDataDir?: string;
}

/** Map a DB message's author kind to the provider-facing stream role. */
function authorKindToStreamRole(kind: AuthorKind): StreamMessage['role'] {
  switch (kind) {
    case 'user':
      return 'user';
    case 'employee':
      return 'assistant';
    case 'system':
      return 'system';
  }
}

const PROVIDER_EMPTY_ASSISTANT_TEXT =
  "I couldn't complete that reply. Provider returned no assistant text.";

function shouldIncludeInHistory(row: MessageRow): boolean {
  const trimmed = row.content.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (row.authorKind !== 'user' && trimmed === PROVIDER_EMPTY_ASSISTANT_TEXT) {
    return false;
  }
  return true;
}

function mapHistory(rows: MessageRow[]): StreamMessage[] {
  return rows.filter(shouldIncludeInHistory).map((row) => ({
    role: authorKindToStreamRole(row.authorKind as AuthorKind),
    content: row.content,
  }));
}

/**
 * Role-relative history mapping for agent↔agent threads. The
 * responding employee's messages map to `assistant`; all other
 * messages map to `user`. This gives each agent the correct
 * first-person perspective regardless of who initiated.
 */
function mapAgentHistory(rows: MessageRow[], respondingEmployeeId: string): StreamMessage[] {
  return rows.filter(shouldIncludeInHistory).map((row) => ({
    role: row.authorId === respondingEmployeeId ? ('assistant' as const) : ('user' as const),
    content: row.content,
  }));
}

function clipText(value: string, maxLength = 220): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 3)).trim()}...`;
}

function packedTurnToStreamMessage(
  turn: {
    role: 'system' | 'user' | 'assistant';
    authorId: string;
    authorKind: AuthorKind;
    content: string;
  },
  respondingEmployeeId?: string,
): StreamMessage {
  if (!respondingEmployeeId) {
    return {
      role: turn.role,
      content: turn.content,
    };
  }
  if (turn.role === 'system') {
    return {
      role: 'system',
      content: turn.content,
    };
  }
  if (turn.authorKind === 'employee') {
    return {
      role: turn.authorId === respondingEmployeeId ? 'assistant' : 'user',
      content: turn.content,
    };
  }
  return {
    role: 'user',
    content: turn.content,
  };
}

function appendPackedContext(system: string, addendum: string): string {
  const trimmedAddendum = addendum.trim();
  if (trimmedAddendum.length === 0) return system;
  return `${system}\n\n## Runtime Context\nUse this section as verified workspace state for this turn. When it includes project, goal, ticket, or approval blocks, answer from those records instead of saying you cannot access that area.\n\n${trimmedAddendum}`;
}

function deriveObjectiveFromRows(rows: MessageRow[], respondingEmployeeId?: string): string | null {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (!row || !shouldIncludeInHistory(row)) continue;
    if (!respondingEmployeeId) {
      if (row.authorKind === 'user') return clipText(row.content);
      continue;
    }
    if (row.authorId !== respondingEmployeeId) {
      return clipText(row.content);
    }
  }
  return null;
}

function summarizeCheckpointCompletion(
  promptTokens: number,
  completionTokens: number,
  latencyMs: number,
  resumeOrigin?: RunCheckpointResumeOrigin | null,
): string {
  const resumePhrase = resumeOriginPhrase(resumeOrigin);
  const prefix = resumePhrase ? `Completed reply ${resumePhrase}` : 'Completed reply';
  return `${prefix} using ${promptTokens} prompt tokens and ${completionTokens} completion tokens in ${latencyMs} ms.`;
}

function summarizeDigest(
  rows: MessageRow[],
  respondingEmployeeId: string,
  threadSubject: string | null,
): string {
  const latestExternal = deriveObjectiveFromRows(rows, respondingEmployeeId);
  let latestResponse: string | null = null;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (!row || !shouldIncludeInHistory(row)) continue;
    if (row.authorId === respondingEmployeeId && row.authorKind === 'employee') {
      latestResponse = clipText(row.content);
      break;
    }
  }

  const lines: string[] = [];
  if (threadSubject && threadSubject.trim().length > 0) {
    lines.push(`Thread focus: ${threadSubject.trim()}`);
  }
  if (latestExternal) {
    lines.push(`Latest request: ${latestExternal}`);
  }
  if (latestResponse) {
    lines.push(`Latest response: ${latestResponse}`);
  }
  if (lines.length === 0) {
    lines.push('Thread state refreshed after a completed run.');
  }
  return lines.join('\n');
}

function collectPackedRefs(
  packed: {
    includedBlocks: Array<{ kind: string; sourceRefId: string | null }>;
  } | null,
  kind: 'approval' | 'artifact',
): string[] {
  if (!packed) return [];
  const refs = new Set<string>();
  for (const block of packed.includedBlocks) {
    if (block.kind !== kind || !block.sourceRefId) continue;
    refs.add(block.sourceRefId);
  }
  return [...refs];
}

function estimateMessageTokens(messages: StreamMessage[]): number {
  let total = 0;
  for (const message of messages) {
    const content =
      typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '');
    total += Math.max(1, Math.ceil(content.length / 4));
  }
  return total;
}

function isResumableCheckpointKind(kind: string): kind is RunCheckpointResumableKind {
  return RUN_CHECKPOINT_RESUMABLE_KINDS.includes(kind as RunCheckpointResumableKind);
}

function checkpointKindLabel(kind: RunCheckpointResumableKind): string {
  if (kind === 'approval-blocked') return 'approval-blocked';
  if (kind === 'budget-blocked') return 'budget-blocked';
  return kind;
}

function resumeOriginPhrase(
  resumeOrigin: RunCheckpointResumeOrigin | null | undefined,
): string | null {
  if (!resumeOrigin) return null;
  return `after resuming from the ${checkpointKindLabel(resumeOrigin.checkpointKind)} checkpoint`;
}

function latestResumeOrigin(
  runCheckpointService:
    | {
        getLatest(input: { companyId: string; threadId: string }): {
          id: string;
          checkpointKind:
            | RunCheckpointResumableKind
            | 'manual'
            | 'completion'
            | 'routine-completed';
          createdAt: number;
        } | null;
      }
    | undefined,
  companyId: string,
  threadId: string,
): RunCheckpointResumeOrigin | null {
  if (!runCheckpointService) return null;
  const latest = runCheckpointService.getLatest({ companyId, threadId });
  if (!latest || !isResumableCheckpointKind(latest.checkpointKind)) return null;
  return {
    checkpointId: latest.id,
    checkpointKind: latest.checkpointKind,
    createdAt: latest.createdAt,
  };
}

class ContextPreparationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContextPreparationError';
  }
}

function classifyCheckpointFailure(
  err: unknown,
  aborted: boolean,
  resumeOrigin?: RunCheckpointResumeOrigin | null,
): {
  checkpointKind: 'stopped' | 'timeout';
  progressSummary: string;
  blockers: Array<{
    kind: 'provider' | 'other';
    refId: string | null;
    summary: string;
  }>;
  nextAction: string | null;
} | null {
  const message = err instanceof Error ? err.message : String(err);
  const resumePhrase = resumeOriginPhrase(resumeOrigin);
  if (aborted || /aborted|canceled/i.test(message)) {
    return {
      checkpointKind: 'stopped',
      progressSummary: resumePhrase
        ? `Run stopped ${resumePhrase} before the reply completed.`
        : 'Run stopped before the reply completed.',
      blockers: [],
      nextAction: 'Resume from the latest checkpoint when ready.',
    };
  }
  if (/timed out|stalled/i.test(message)) {
    return {
      checkpointKind: 'timeout',
      progressSummary: resumePhrase
        ? `Run timed out ${resumePhrase} before the reply completed.`
        : 'Run timed out before the reply completed.',
      blockers: [
        {
          kind: 'provider',
          refId: null,
          summary: message,
        },
      ],
      nextAction: 'Retry the run from the latest checkpoint.',
    };
  }
  return null;
}

function normalizePositiveInt(value: number, fallback = 1): number {
  if (!Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  return rounded < 1 ? 1 : rounded;
}

function normalizeProviderCaps(
  providerCaps: Record<string, number> | undefined,
): Record<string, number> {
  if (!providerCaps) return {};
  const normalized: Record<string, number> = {};
  for (const [kind, cap] of Object.entries(providerCaps)) {
    normalized[kind] = normalizePositiveInt(cap, 1);
  }
  return normalized;
}

export function buildOrchestrator(opts: BuildOrchestratorOptions): Orchestrator {
  const {
    bus,
    messagesRepo,
    runsRepo,
    budgetGovernance,
    employeesRepo,
    companiesRepo,
    threadsRepo,
    ticketsRepo,
    calcCost,
    resolveSystemPrompt,
    resolveProvider,
    resolveTools,
    resolveExecutionWorkspace,
    vaultService,
    contextAssemblerService,
    contextPackerService,
    threadDigestService,
    runCheckpointService,
    contextTargetTokenBudget,
    contextRecentTurnLimit,
    getContextMemorySettings,
    slots,
    providerCaps,
    now,
    runTimeoutMs,
    runIdleTimeoutMs,
    userDataDir,
  } = opts;

  interface ResolvedProvider {
    providerName: string;
    providerKind?: string;
    model: string;
    stream: ProviderStreamFn;
  }

  interface PendingTaskBase {
    threadId: string;
    employeeId: string;
    resolve: () => void;
    reject: (reason: unknown) => void;
  }

  interface PendingChatTask extends PendingTaskBase {
    kind: 'chat';
    userMessageId: string;
  }

  interface PendingAgentReplyTask extends PendingTaskBase {
    kind: 'agent-reply';
    triggerMessageId: string;
  }

  type PendingTask = PendingChatTask | PendingAgentReplyTask;

  let currentSlots = normalizePositiveInt(slots, 1);
  let currentProviderCaps = normalizeProviderCaps(providerCaps);
  let paused = false;
  let dispatching = false;
  let dispatchRequested = false;
  let activeCount = 0;
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;

  const pending: PendingTask[] = [];
  const drainWaiters: Array<() => void> = [];
  const activeByProviderKind = new Map<string, number>();
  const activeByThread = new Set<string>();
  const activeControllersByThread = new Map<string, AbortController>();

  // Per-company pause tracking for the meeting primitive.
  const pausedCompanies = new Set<string>();
  const companyGates = new Map<string, { resolve: () => void; promise: Promise<void> }>();
  const companyInFlight = new Map<string, number>();
  const companyDrainWaiters = new Map<string, Array<() => void>>();

  async function prepareExecutionContext(args: {
    companyId: string;
    threadId: string;
    employeeId: string;
    system: string;
    rawRows: MessageRow[];
    rawHistory: StreamMessage[];
    mode: 'chat' | 'agent-reply';
  }): Promise<{
    system: string;
    messages: StreamMessage[];
    packedContext: {
      usedTokens: number;
      includedBlocks: Array<{ kind: string; sourceRefId: string | null }>;
      resumeOrigin: RunCheckpointResumeOrigin | null;
    } | null;
  }> {
    if (!contextAssemblerService || !contextPackerService) {
      return {
        system: args.system,
        messages: args.rawHistory,
        packedContext: null,
      };
    }

    // Read per turn — Settings → Memory changes apply to the next turn.
    const memorySettings = getContextMemorySettings?.() ?? {};
    const effectiveContextTargetTokenBudget =
      memorySettings.targetTokenBudget ??
      contextTargetTokenBudget ??
      MEMORY_TARGET_TOKEN_BUDGET_OPTIONS[1];
    const effectiveRecentTurnLimit = memorySettings.recentTurnLimit ?? contextRecentTurnLimit;

    try {
      const assembled = await contextAssemblerService.assembleThreadContext({
        companyId: args.companyId,
        threadId: args.threadId,
        employeeId: args.employeeId,
        recentTurnLimit: effectiveRecentTurnLimit,
      });
      const packed = contextPackerService.packContext({
        context: assembled,
        targetTokenBudget: effectiveContextTargetTokenBudget,
      });
      return {
        system: appendPackedContext(args.system, packed.systemAddendum),
        messages: packed.packedTurns.map((turn) =>
          packedTurnToStreamMessage(
            turn,
            args.mode === 'agent-reply' ? args.employeeId : undefined,
          ),
        ),
        packedContext: {
          usedTokens: packed.usedTokens,
          includedBlocks: packed.includedBlocks.map((block) => ({
            kind: block.kind,
            sourceRefId: block.sourceRefId,
          })),
          resumeOrigin: packed.resumeOrigin,
        },
      };
    } catch (err) {
      const rawHistoryTokens = estimateMessageTokens(args.rawHistory);
      if (rawHistoryTokens > effectiveContextTargetTokenBudget) {
        throw new ContextPreparationError(
          `[orchestrator] minimum viable packed context could not be assembled and raw history requires about ${rawHistoryTokens} tokens, exceeding the ${effectiveContextTargetTokenBudget}-token target`,
        );
      }
      console.warn('[orchestrator] context packing failed, falling back to raw history:', err);
      return {
        system: args.system,
        messages: args.rawHistory,
        packedContext: null,
      };
    }
  }

  function recordRunCheckpoint(args: {
    companyId: string;
    threadId: string;
    employeeId: string;
    respondingEmployeeId: string;
    rows: MessageRow[];
    packedContext: {
      includedBlocks: Array<{ kind: string; sourceRefId: string | null }>;
      resumeOrigin: RunCheckpointResumeOrigin | null;
    } | null;
    runId?: string | null;
    checkpointKind: 'completion' | 'stopped' | 'timeout' | 'approval-blocked' | 'budget-blocked';
    progressSummary: string;
    blockers?: Array<{
      kind: 'approval' | 'budget' | 'authority' | 'provider' | 'dependency' | 'operator' | 'other';
      refId: string | null;
      summary: string;
    }>;
    nextAction?: string | null;
    activeArtifactRefs?: string[];
    unresolvedApprovalRefs?: string[];
    resumeOrigin?: RunCheckpointResumeOrigin | null;
  }): void {
    if (!runCheckpointService) return;
    try {
      const activeArtifactRefs = new Set(args.activeArtifactRefs ?? []);
      for (const ref of collectPackedRefs(args.packedContext, 'artifact')) {
        activeArtifactRefs.add(ref);
      }
      const unresolvedApprovalRefs = new Set(args.unresolvedApprovalRefs ?? []);
      for (const ref of collectPackedRefs(args.packedContext, 'approval')) {
        unresolvedApprovalRefs.add(ref);
      }
      runCheckpointService.createCheckpoint({
        companyId: args.companyId,
        threadId: args.threadId,
        runId: args.runId ?? null,
        employeeId: args.employeeId,
        checkpointKind: args.checkpointKind,
        objective: deriveObjectiveFromRows(args.rows, args.respondingEmployeeId),
        progressSummary: args.progressSummary,
        blockers: args.blockers ?? [],
        nextAction: args.nextAction ?? null,
        activeArtifactRefs: [...activeArtifactRefs],
        unresolvedApprovalRefs: [...unresolvedApprovalRefs],
        resumeOrigin: args.resumeOrigin ?? args.packedContext?.resumeOrigin ?? null,
        createdAt: now?.() ?? Date.now(),
      });
    } catch (err) {
      console.warn('[orchestrator] failed to persist run checkpoint:', err);
    }
  }

  function refreshThreadDigest(args: {
    companyId: string;
    threadId: string;
    respondingEmployeeId: string;
    threadSubject: string | null;
    rows: MessageRow[];
    packedContext: {
      usedTokens: number;
    } | null;
  }): void {
    if (!threadDigestService) return;
    try {
      const latest = threadDigestService.getLatest({
        companyId: args.companyId,
        threadId: args.threadId,
      });
      if (
        latest &&
        !threadDigestService.shouldRefresh({ companyId: args.companyId, threadId: args.threadId })
      ) {
        return;
      }
      threadDigestService.upsertDigest({
        companyId: args.companyId,
        threadId: args.threadId,
        summary: summarizeDigest(args.rows, args.respondingEmployeeId, args.threadSubject),
        pinnedFacts: latest?.pinnedFacts ?? [],
        lastSummarizedMessageId: args.rows.at(-1)?.id ?? null,
        estimatedTokens: args.packedContext?.usedTokens ?? 0,
        freshness: 'fresh',
      });
    } catch (err) {
      console.warn('[orchestrator] failed to refresh thread digest:', err);
    }
  }

  function incrementCompanyInFlight(companyId: string): void {
    companyInFlight.set(companyId, (companyInFlight.get(companyId) ?? 0) + 1);
  }

  function decrementCompanyInFlight(companyId: string): void {
    const count = (companyInFlight.get(companyId) ?? 1) - 1;
    if (count <= 0) {
      companyInFlight.delete(companyId);
      const waiters = companyDrainWaiters.get(companyId);
      if (waiters) {
        for (const resolve of waiters) resolve();
        companyDrainWaiters.delete(companyId);
      }
    } else {
      companyInFlight.set(companyId, count);
    }
  }

  function waitForCompanyDrain(companyId: string): Promise<void> {
    if ((companyInFlight.get(companyId) ?? 0) === 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const waiters = companyDrainWaiters.get(companyId) ?? [];
      waiters.push(resolve);
      companyDrainWaiters.set(companyId, waiters);
    });
  }

  async function waitIfCompanyPaused(companyId: string): Promise<void> {
    const gate = companyGates.get(companyId);
    if (gate && pausedCompanies.has(companyId)) {
      await gate.promise;
    }
  }

  function resolveCurrentTicketId(args: {
    thread: ThreadRow;
    companyId: string;
    employeeId: string;
  }): string | null {
    if (args.thread.kind !== 'ticket' || !ticketsRepo) return null;
    const ticket = ticketsRepo.getByThreadId(args.thread.id);
    if (!ticket || ticket.companyId !== args.companyId) return null;
    if (ticket.assigneeId === args.employeeId) return ticket.id;
    const isTicketParticipant = threadsRepo
      .listMembers(args.thread.id)
      .some((member) => member.memberKind === 'employee' && member.memberId === args.employeeId);
    if (!isTicketParticipant) return null;
    return ticket.id;
  }

  function notifyDrainIfIdle(): void {
    if (activeCount === 0 && drainWaiters.length > 0) {
      const waiters = drainWaiters.splice(0, drainWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  function getProviderCap(providerKind: string | undefined): number {
    if (!providerKind) return Number.POSITIVE_INFINITY;
    const configured = currentProviderCaps[providerKind];
    return configured === undefined
      ? Number.POSITIVE_INFINITY
      : normalizePositiveInt(configured, 1);
  }

  async function assertTurnBudgetAllowed(args: {
    companyId: string;
    threadId: string;
    employeeId: string;
    respondingEmployeeId: string;
    rows: MessageRow[];
  }): Promise<void> {
    if (!budgetGovernance?.assertExecutionAllowed) return;

    const admission = await budgetGovernance.assertExecutionAllowed({
      companyId: args.companyId,
      employeeId: args.employeeId,
      executionKind: 'agentic',
    });
    if (admission.allowed) return;

    const pendingApproval = admission.approvalItem?.status === 'pending';
    const reason =
      admission.reason ??
      (pendingApproval
        ? 'Execution is waiting on budget approval before the run can start.'
        : 'Execution is blocked by budget policy before the run can start.');

    recordRunCheckpoint({
      companyId: args.companyId,
      threadId: args.threadId,
      employeeId: args.employeeId,
      respondingEmployeeId: args.respondingEmployeeId,
      rows: args.rows,
      packedContext: null,
      checkpointKind: pendingApproval ? 'approval-blocked' : 'budget-blocked',
      progressSummary: pendingApproval
        ? 'Run could not start because budget approval is still pending.'
        : 'Run could not start because budget policy blocked execution.',
      blockers: [
        {
          kind: pendingApproval ? 'approval' : 'budget',
          refId: pendingApproval
            ? (admission.approvalItem?.id ?? null)
            : (admission.policy?.id ?? admission.approvalItem?.id ?? null),
          summary: reason,
        },
      ],
      nextAction: pendingApproval
        ? 'Review the pending budget approval, then retry from the latest checkpoint.'
        : 'Adjust the budget policy or approval state, then retry from the latest checkpoint.',
      unresolvedApprovalRefs:
        pendingApproval && admission.approvalItem ? [admission.approvalItem.id] : [],
      resumeOrigin: latestResumeOrigin(runCheckpointService, args.companyId, args.threadId),
    });

    throw new Error(reason);
  }

  function buildExecutionDeps(employee: EmployeeRow, company: CompanyRow) {
    if (!userDataDir) return undefined;
    const workspaceRoot = resolveExecutionWorkspace?.({ employee, company }) ?? null;
    return {
      userDataDir,
      companySlug: company.slug,
      companyId: company.id,
      employeeId: employee.id,
      ...(vaultService ? { vault: vaultService } : {}),
      ...(workspaceRoot ? { workspaceRoot } : {}),
    };
  }

  function ensureThreadMember(args: {
    threadId: string;
    memberId: string;
    memberKind: 'user' | 'employee';
  }): void {
    const alreadyMember = threadsRepo
      .listMembers(args.threadId)
      .some((member) => member.memberId === args.memberId && member.memberKind === args.memberKind);
    if (alreadyMember) return;
    threadsRepo.addMember({
      threadId: args.threadId,
      memberId: args.memberId,
      memberKind: args.memberKind,
    });
  }

  async function materializeColleagueAssignment(
    args: MaterializeColleagueAssignmentInput,
  ): Promise<{ ticketId: string; ticketThreadId: string; triggerMessageId: string } | null> {
    if (!ticketsRepo) return null;

    const sender = employeesRepo.getById(args.senderEmployeeId);
    const recipient = employeesRepo.getById(args.recipientEmployeeId);
    if (!sender || sender.companyId !== args.companyId) {
      throw new Error(`sender "${args.senderEmployeeId}" is not available in this company`);
    }
    if (!recipient || recipient.companyId !== args.companyId) {
      throw new Error(`recipient "${args.recipientEmployeeId}" is not available in this company`);
    }

    const ticketId = ticketsRepo.create({
      companyId: args.companyId,
      title: args.ticketTitle,
      description: `Delegated from ${sender.name} to ${recipient.name} via agent-to-agent chat.\n\n${args.message.trim()}`,
      priority: args.priority,
      assigneeId: recipient.id,
      reporterId: sender.id,
      reporterKind: 'employee',
      labelsJson: JSON.stringify(args.labels),
    });

    ticketsRepo.assign(ticketId, recipient.id);

    const ticket = ticketsRepo.getById(ticketId);
    if (!ticket || ticket.companyId !== args.companyId) {
      throw new Error(`created ticket "${ticketId}" could not be verified`);
    }

    let ticketThreadId = ticket.threadId;
    if (!ticketThreadId) {
      ticketThreadId = threadsRepo.create({
        companyId: args.companyId,
        kind: 'ticket',
        subject: ticket.title,
        createdBy: sender.id,
      });
      ticketsRepo.setThreadId(ticketId, ticketThreadId);
    }

    ensureThreadMember({ threadId: ticketThreadId, memberId: HUMAN_USER_ID, memberKind: 'user' });
    ensureThreadMember({ threadId: ticketThreadId, memberId: sender.id, memberKind: 'employee' });
    ensureThreadMember({
      threadId: ticketThreadId,
      memberId: recipient.id,
      memberKind: 'employee',
    });

    const materializedAt = now?.() ?? Date.now();
    const triggerMessageId = messagesRepo.append({
      threadId: ticketThreadId,
      authorId: sender.id,
      authorKind: 'employee',
      isAgentInitiated: true,
      content: `Delegated by ${sender.name}: **${ticket.title}**\n\n${args.message.trim()}\n\nBegin work from this ticket. Reply with your assessment, concrete next action, blockers, and expected handoff.`,
    });
    threadsRepo.updateLastMessageAt(ticketThreadId, materializedAt);

    try {
      bus.emit({
        type: 'ticket.created',
        companyId: args.companyId,
        actorId: sender.id,
        actorKind: 'employee',
        payload: {
          ticketId,
          companyId: args.companyId,
          title: ticket.title,
          assigneeId: recipient.id,
          createdAt: materializedAt,
        },
      });
    } catch {
      // Durable ticket exists; event fan-out is best-effort at this boundary.
    }

    try {
      bus.emit({
        type: 'ticket.assigned',
        companyId: args.companyId,
        actorId: sender.id,
        actorKind: 'employee',
        payload: {
          ticketId,
          companyId: args.companyId,
          assigneeId: recipient.id,
          previousAssigneeId: null,
          threadId: ticketThreadId,
          assignedAt: materializedAt,
        },
      });
    } catch {
      // Durable assignment exists; event fan-out is best-effort at this boundary.
    }

    try {
      bus.emit({
        type: 'task.delegated',
        companyId: args.companyId,
        actorId: sender.id,
        actorKind: 'employee',
        payload: {
          ticketId,
          planId: `agent-message:${args.dmMessageId}`,
          assigneeId: recipient.id,
          assigneeName: recipient.name,
          parentProjectId: null,
          threadId: ticketThreadId,
          sourceThreadId: args.dmThreadId,
          sourceMessageId: args.dmMessageId,
          executionQueued: true,
          fallbackUsed: false,
          attemptCount: 1,
        },
      });
    } catch {
      // Durable ticket exists; event fan-out is best-effort at this boundary.
    }

    return { ticketId, ticketThreadId, triggerMessageId };
  }

  async function runTurn(
    args: EnqueueChatArgs,
    provider: ResolvedProvider,
    signal: AbortSignal,
  ): Promise<void> {
    const thread = threadsRepo.getById(args.threadId);
    if (!thread) {
      throw new Error(`orchestrator: thread not found: ${args.threadId}`);
    }

    await waitIfCompanyPaused(thread.companyId);

    const employee = employeesRepo.getById(args.employeeId);
    if (!employee) {
      throw new Error(`orchestrator: employee not found: ${args.employeeId}`);
    }
    if (employee.companyId !== thread.companyId) {
      throw new Error(
        `orchestrator: employee ${args.employeeId} does not belong to ` +
          `thread ${args.threadId}'s company`,
      );
    }

    const company = companiesRepo.getById(thread.companyId);
    if (!company) {
      throw new Error(`orchestrator: company not found: ${thread.companyId}`);
    }

    let currentRunId = '';
    const getRunId = () => currentRunId;

    const [baseSystem, toolConfig] = await Promise.all([
      resolveSystemPrompt({ employee, company, threadId: args.threadId }),
      resolveTools ? resolveTools({ employee, company, getRunId }) : Promise.resolve(null),
    ]);

    const historyRows = messagesRepo.listByThread(args.threadId);
    const rawHistory = mapHistory(historyRows);
    const executionContext = await prepareExecutionContext({
      companyId: company.id,
      threadId: args.threadId,
      employeeId: args.employeeId,
      system: baseSystem,
      rawRows: historyRows,
      rawHistory,
      mode: 'chat',
    });
    const currentTicketId = resolveCurrentTicketId({
      thread,
      companyId: company.id,
      employeeId: args.employeeId,
    });
    const builtInSpecs = buildBuiltInTools(
      {
        bus,
        employees: employeesRepo,
        messages: messagesRepo,
        threads: threadsRepo,
        enqueueAgentReply: enqueueAgentReplyInternal,
        materializeColleagueAssignment,
        execution: buildExecutionDeps(employee, company),
      },
      args.employeeId,
      company.id,
    );

    let finalTools: Record<string, unknown> | undefined;
    let finalMaxSteps = 1;

    const { buildProviderTools } = await import('@team-x/provider-router');
    const builtInToolsRecord = buildProviderTools(builtInSpecs);
    if (toolConfig) {
      finalTools = { ...builtInToolsRecord, ...toolConfig.tools };
      finalMaxSteps = toolConfig.maxSteps;
    } else if (builtInSpecs.length > 0) {
      finalTools = builtInToolsRecord;
      finalMaxSteps = 5;
    }

    await runAgent(
      {
        bus,
        messages: messagesRepo,
        runs: runsRepo,
        budgetGovernance,
        calcCost,
        now,
      },
      {
        companyId: company.id,
        threadId: args.threadId,
        employeeId: args.employeeId,
        system: executionContext.system,
        messages: executionContext.messages,
        provider: provider.stream,
        providerName: provider.providerName,
        model: provider.model,
        currentTicketId,
        signal,
        timeoutMs: runTimeoutMs,
        idleTimeoutMs: runIdleTimeoutMs,
        ...(finalTools
          ? {
              tools: finalTools,
              maxSteps: finalMaxSteps,
              onRunCreated: (runId: string) => {
                currentRunId = runId;
              },
            }
          : {}),
      },
    )
      .then((result) => {
        threadsRepo.updateLastMessageAt(args.threadId, now?.() ?? Date.now());
        const finalRows = messagesRepo.listByThread(args.threadId);
        recordRunCheckpoint({
          companyId: company.id,
          threadId: args.threadId,
          employeeId: args.employeeId,
          respondingEmployeeId: args.employeeId,
          rows: finalRows,
          packedContext: executionContext.packedContext,
          runId: result.runId,
          checkpointKind: 'completion',
          progressSummary: summarizeCheckpointCompletion(
            result.promptTokens,
            result.completionTokens,
            result.latencyMs,
            executionContext.packedContext?.resumeOrigin,
          ),
        });
        refreshThreadDigest({
          companyId: company.id,
          threadId: args.threadId,
          respondingEmployeeId: args.employeeId,
          threadSubject: thread.subject,
          rows: finalRows,
          packedContext: executionContext.packedContext,
        });
      })
      .catch((err) => {
        threadsRepo.updateLastMessageAt(args.threadId, now?.() ?? Date.now());
        const failure = classifyCheckpointFailure(
          err,
          signal.aborted,
          executionContext.packedContext?.resumeOrigin,
        );
        if (failure) {
          recordRunCheckpoint({
            companyId: company.id,
            threadId: args.threadId,
            employeeId: args.employeeId,
            respondingEmployeeId: args.employeeId,
            rows: messagesRepo.listByThread(args.threadId),
            packedContext: executionContext.packedContext,
            runId: currentRunId || null,
            checkpointKind: failure.checkpointKind,
            progressSummary: failure.progressSummary,
            blockers: failure.blockers,
            nextAction: failure.nextAction,
          });
        }
        throw err;
      });
  }

  async function runAgentReplyTurn(
    args: EnqueueAgentReplyArgs,
    provider: ResolvedProvider,
    signal: AbortSignal,
  ): Promise<void> {
    const thread = threadsRepo.getById(args.threadId);
    if (!thread) {
      throw new Error(`orchestrator: thread not found: ${args.threadId}`);
    }

    await waitIfCompanyPaused(thread.companyId);

    const employee = employeesRepo.getById(args.employeeId);
    if (!employee) {
      throw new Error(`orchestrator: employee not found: ${args.employeeId}`);
    }
    if (employee.companyId !== thread.companyId) {
      throw new Error(
        `orchestrator: employee ${args.employeeId} does not belong to ` +
          `thread ${args.threadId}'s company`,
      );
    }

    const company = companiesRepo.getById(thread.companyId);
    if (!company) {
      throw new Error(`orchestrator: company not found: ${thread.companyId}`);
    }

    let currentRunId = '';
    const getRunId = () => currentRunId;

    const [baseSystem, toolConfig] = await Promise.all([
      resolveSystemPrompt({ employee, company, threadId: args.threadId }),
      resolveTools ? resolveTools({ employee, company, getRunId }) : Promise.resolve(null),
    ]);

    const historyRows = messagesRepo.listByThread(args.threadId);
    const rawHistory = mapAgentHistory(historyRows, args.employeeId);
    const executionContext = await prepareExecutionContext({
      companyId: company.id,
      threadId: args.threadId,
      employeeId: args.employeeId,
      system: baseSystem,
      rawRows: historyRows,
      rawHistory,
      mode: 'agent-reply',
    });
    const currentTicketId = resolveCurrentTicketId({
      thread,
      companyId: company.id,
      employeeId: args.employeeId,
    });
    const builtInSpecs = buildBuiltInTools(
      {
        bus,
        employees: employeesRepo,
        messages: messagesRepo,
        threads: threadsRepo,
        enqueueAgentReply: enqueueAgentReplyInternal,
        materializeColleagueAssignment,
        execution: buildExecutionDeps(employee, company),
      },
      args.employeeId,
      company.id,
    );

    const { buildProviderTools } = await import('@team-x/provider-router');
    const builtInToolsRecord = buildProviderTools(builtInSpecs);

    let finalTools: Record<string, unknown> | undefined;
    let finalMaxSteps = 1;

    if (toolConfig) {
      finalTools = { ...builtInToolsRecord, ...toolConfig.tools };
      finalMaxSteps = toolConfig.maxSteps;
    } else if (builtInSpecs.length > 0) {
      finalTools = builtInToolsRecord;
      finalMaxSteps = 5;
    }

    await runAgent(
      {
        bus,
        messages: messagesRepo,
        runs: runsRepo,
        budgetGovernance,
        calcCost,
        now,
      },
      {
        companyId: company.id,
        threadId: args.threadId,
        employeeId: args.employeeId,
        system: executionContext.system,
        messages: executionContext.messages,
        provider: provider.stream,
        providerName: provider.providerName,
        model: provider.model,
        currentTicketId,
        signal,
        timeoutMs: runTimeoutMs,
        idleTimeoutMs: runIdleTimeoutMs,
        ...(finalTools
          ? {
              tools: finalTools,
              maxSteps: finalMaxSteps,
              onRunCreated: (runId: string) => {
                currentRunId = runId;
              },
            }
          : {}),
      },
    )
      .then((result) => {
        threadsRepo.updateLastMessageAt(args.threadId, now?.() ?? Date.now());
        const finalRows = messagesRepo.listByThread(args.threadId);
        recordRunCheckpoint({
          companyId: company.id,
          threadId: args.threadId,
          employeeId: args.employeeId,
          respondingEmployeeId: args.employeeId,
          rows: finalRows,
          packedContext: executionContext.packedContext,
          runId: result.runId,
          checkpointKind: 'completion',
          progressSummary: summarizeCheckpointCompletion(
            result.promptTokens,
            result.completionTokens,
            result.latencyMs,
            executionContext.packedContext?.resumeOrigin,
          ),
        });
        refreshThreadDigest({
          companyId: company.id,
          threadId: args.threadId,
          respondingEmployeeId: args.employeeId,
          threadSubject: thread.subject,
          rows: finalRows,
          packedContext: executionContext.packedContext,
        });
      })
      .catch((err) => {
        threadsRepo.updateLastMessageAt(args.threadId, now?.() ?? Date.now());
        const failure = classifyCheckpointFailure(
          err,
          signal.aborted,
          executionContext.packedContext?.resumeOrigin,
        );
        if (failure) {
          recordRunCheckpoint({
            companyId: company.id,
            threadId: args.threadId,
            employeeId: args.employeeId,
            respondingEmployeeId: args.employeeId,
            rows: messagesRepo.listByThread(args.threadId),
            packedContext: executionContext.packedContext,
            runId: currentRunId || null,
            checkpointKind: failure.checkpointKind,
            progressSummary: failure.progressSummary,
            blockers: failure.blockers,
            nextAction: failure.nextAction,
          });
        }
        throw err;
      });
  }

  function settleTask(task: PendingTask, err: unknown): void {
    task.reject(err);
  }

  /**
   * Tell the dashboard a turn was refused before it started — a provider the
   * privacy tier forbids, a missing API key, a disabled provider. Every caller
   * otherwise only logs the rejection, so the employee would just never
   * answer. Best-effort: the caller still receives the error.
   */
  function reportRefusedTurn(task: PendingTask, companyId: string, err: unknown): void {
    try {
      bus.emit({
        type: 'work.failed',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: {
          threadId: task.threadId,
          employeeId: task.employeeId,
          messageId: task.kind === 'chat' ? task.userMessageId : task.triggerMessageId,
          error: err instanceof Error ? err.message : String(err),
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

  function cancelPendingTasksForThread(threadId: string): boolean {
    let canceled = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      const task = pending[i];
      if (!task || task.threadId !== threadId) continue;
      pending.splice(i, 1);
      canceled = true;
      task.reject(new Error('Run canceled by user'));
    }
    return canceled;
  }

  async function selectNextDispatchable(): Promise<{
    task: PendingTask;
    companyId: string;
    provider: ResolvedProvider;
  } | null> {
    for (let i = 0; i < pending.length; i++) {
      const task = pending[i];
      if (!task) continue;
      if (activeByThread.has(task.threadId)) continue;

      const thread = threadsRepo.getById(task.threadId);
      if (!thread) {
        pending.splice(i, 1);
        settleTask(task, new Error(`orchestrator: thread not found: ${task.threadId}`));
        i--;
        continue;
      }
      if (pausedCompanies.has(thread.companyId)) continue;

      const employee = employeesRepo.getById(task.employeeId);
      if (!employee) {
        pending.splice(i, 1);
        settleTask(task, new Error(`orchestrator: employee not found: ${task.employeeId}`));
        i--;
        continue;
      }
      if (employee.companyId !== thread.companyId) {
        pending.splice(i, 1);
        settleTask(
          task,
          new Error(
            `orchestrator: employee ${task.employeeId} does not belong to ` +
              `thread ${task.threadId}'s company`,
          ),
        );
        i--;
        continue;
      }

      try {
        await assertTurnBudgetAllowed({
          companyId: thread.companyId,
          threadId: task.threadId,
          employeeId: task.employeeId,
          respondingEmployeeId: task.employeeId,
          rows: messagesRepo.listByThread(task.threadId),
        });
      } catch (err) {
        pending.splice(i, 1);
        settleTask(task, err);
        i--;
        continue;
      }

      let provider: ResolvedProvider;
      try {
        provider = await resolveProvider(employee);
      } catch (err) {
        pending.splice(i, 1);
        reportRefusedTurn(task, thread.companyId, err);
        settleTask(task, err);
        i--;
        continue;
      }

      if (shuttingDown) return null;
      if (activeByThread.has(task.threadId) || pausedCompanies.has(thread.companyId)) continue;
      if (provider.providerKind) {
        const inFlightForKind = activeByProviderKind.get(provider.providerKind) ?? 0;
        if (inFlightForKind >= getProviderCap(provider.providerKind)) {
          continue;
        }
      }

      const pendingIndex = pending.indexOf(task);
      if (pendingIndex === -1) continue;
      pending.splice(pendingIndex, 1);
      return { task, companyId: thread.companyId, provider };
    }
    return null;
  }

  function scheduleDispatch(): void {
    if (dispatching || paused || shuttingDown) {
      if (dispatching && !paused && !shuttingDown) {
        dispatchRequested = true;
      }
      notifyDrainIfIdle();
      return;
    }
    dispatching = true;
    void (async () => {
      try {
        while (!paused && !shuttingDown && activeCount < currentSlots) {
          const next = await selectNextDispatchable();
          if (!next) break;
          if (paused || shuttingDown || activeCount >= currentSlots) {
            pending.unshift(next.task);
            break;
          }

          const controller = new AbortController();
          activeCount++;
          activeByThread.add(next.task.threadId);
          activeControllersByThread.set(next.task.threadId, controller);
          if (next.provider.providerKind) {
            activeByProviderKind.set(
              next.provider.providerKind,
              (activeByProviderKind.get(next.provider.providerKind) ?? 0) + 1,
            );
          }
          incrementCompanyInFlight(next.companyId);

          const runPromise =
            next.task.kind === 'chat'
              ? runTurn(next.task, next.provider, controller.signal)
              : runAgentReplyTurn(next.task, next.provider, controller.signal);

          runPromise.then(next.task.resolve, next.task.reject).finally(() => {
            activeCount--;
            activeByThread.delete(next.task.threadId);
            if (activeControllersByThread.get(next.task.threadId) === controller) {
              activeControllersByThread.delete(next.task.threadId);
            }
            if (next.provider.providerKind) {
              const remaining = (activeByProviderKind.get(next.provider.providerKind) ?? 1) - 1;
              if (remaining <= 0) {
                activeByProviderKind.delete(next.provider.providerKind);
              } else {
                activeByProviderKind.set(next.provider.providerKind, remaining);
              }
            }
            decrementCompanyInFlight(next.companyId);
            notifyDrainIfIdle();
            scheduleDispatch();
          });
        }
      } finally {
        dispatching = false;
        if (
          dispatchRequested &&
          !paused &&
          !shuttingDown &&
          activeCount < currentSlots &&
          pending.length > 0
        ) {
          dispatchRequested = false;
          scheduleDispatch();
        } else {
          dispatchRequested = false;
          notifyDrainIfIdle();
        }
      }
    })();
  }

  function enqueuePending(task: PendingTask): Promise<void> {
    if (shuttingDown) {
      return Promise.reject(
        new Error('orchestrator: cannot enqueue — orchestrator is shutting down'),
      );
    }
    return new Promise<void>((resolve, reject) => {
      pending.push({ ...task, resolve, reject });
      scheduleDispatch();
    });
  }

  const enqueueAgentReplyInternal: EnqueueAgentReplyFn = (args) =>
    enqueuePending({
      kind: 'agent-reply',
      threadId: args.threadId,
      employeeId: args.employeeId,
      triggerMessageId: args.triggerMessageId,
      resolve: () => undefined,
      reject: () => undefined,
    });

  return {
    enqueueChat(args: EnqueueChatArgs): Promise<void> {
      return enqueuePending({
        kind: 'chat',
        threadId: args.threadId,
        employeeId: args.employeeId,
        userMessageId: args.userMessageId,
        resolve: () => undefined,
        reject: () => undefined,
      });
    },

    enqueueAgentReply(args: EnqueueAgentReplyArgs): Promise<void> {
      return enqueueAgentReplyInternal(args);
    },

    stopThread(threadId: string): boolean {
      let stopped = false;
      const controller = activeControllersByThread.get(threadId);
      if (controller && !controller.signal.aborted) {
        controller.abort();
        stopped = true;
      }
      if (cancelPendingTasksForThread(threadId)) {
        stopped = true;
        scheduleDispatch();
      }
      return stopped;
    },

    pause(): void {
      paused = true;
    },

    resume(): void {
      if (shuttingDown) return;
      paused = false;
      scheduleDispatch();
    },

    async pauseCompany(companyId: string): Promise<void> {
      if (pausedCompanies.has(companyId)) return;
      pausedCompanies.add(companyId);
      companiesRepo.setStatus(companyId, 'meeting');

      let gateResolve: () => void = () => {
        /* replaced synchronously by the Promise executor below */
      };
      const gatePromise = new Promise<void>((resolve) => {
        gateResolve = resolve;
      });
      companyGates.set(companyId, { resolve: gateResolve, promise: gatePromise });

      await waitForCompanyDrain(companyId);
    },

    resumeCompany(companyId: string): void {
      if (!pausedCompanies.has(companyId)) return;
      pausedCompanies.delete(companyId);
      companiesRepo.setStatus(companyId, 'running');

      const gate = companyGates.get(companyId);
      if (gate) {
        gate.resolve();
        companyGates.delete(companyId);
      }
      scheduleDispatch();
    },

    isCompanyPaused(companyId: string): boolean {
      return pausedCompanies.has(companyId);
    },

    shutdown(): Promise<void> {
      if (shutdownPromise) return shutdownPromise;
      shuttingDown = true;
      paused = true;
      const err = new Error('orchestrator: pending work canceled by shutdown');
      while (pending.length > 0) {
        const task = pending.shift();
        if (task) task.reject(err);
      }
      shutdownPromise =
        activeCount === 0
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              drainWaiters.push(resolve);
            });
      return shutdownPromise;
    },

    updateConcurrency(args: UpdateConcurrencyArgs): void {
      if (args.slots !== undefined) {
        currentSlots = normalizePositiveInt(args.slots, currentSlots);
      }
      if (args.providerCaps !== undefined) {
        currentProviderCaps = {
          ...currentProviderCaps,
          ...normalizeProviderCaps(args.providerCaps),
        };
      }
      if (!paused && !shuttingDown) {
        scheduleDispatch();
      }
    },

    get bus() {
      return bus;
    },
  };
}

// Proactive dispatcher helper for proactive work execution
export { createProactiveDispatcher } from './proactive-dispatch.js';
export type {
  EnqueueProactiveArgs,
  ProactiveDispatcher,
  ProactiveDispatcherDeps,
  ProactiveEnqueueResult,
} from './proactive-dispatch.js';
export { isWorkFailureReported } from './work-failure-reports.js';
