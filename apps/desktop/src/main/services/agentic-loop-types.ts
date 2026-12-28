/** The agentic loop's contract, and what it needs from the rest of the app. */

import {
  DEFAULT_MAX_STEPS,
  type LoopCompleteFn,
  type LoopStep,
  type Tool,
} from '@team-x/intelligence';
import type {
  ActorKind,
  AgenticRunSnapshot,
  DashboardEvent,
  EventType,
} from '@team-x/shared-types';

import type { TurnBill } from '../orchestrator/turn-bill.js';

import type { ModelCallGate } from './model-call-gate.js';

/**
 * Minimal employee projection used by the loop to (a) author messages
 * + bus events with the actor's identity, and (b) hand the level-aware
 * `buildTools` closure enough information to gate the write-side tool
 * registry. Phase 5 — M32 T3.
 */
export interface AgenticLoopEmployeeContext {
  readonly id: string;
  readonly level: string;
  readonly isSystem: boolean;
}

/**
 * Lookup row returned by `getById`. Adds `companyId` so the service
 * can guard against an employee from a different company being passed
 * in as an explicit `employeeId` on `start()`.
 */
export interface AgenticLoopEmployeeLookup extends AgenticLoopEmployeeContext {
  readonly companyId: string;
}

export interface AgenticLoopEmployeesRepo {
  findSystemByRoleId(companyId: string, roleId: string): { id: string } | null;
  /**
   * Lookup any employee by id. REQUIRED only when `start()` is called
   * with an explicit `employeeId` — when omitted, the loop falls back
   * to `findSystemByRoleId` and the M31 system-agent path. M32 T3.
   */
  getById?(id: string): AgenticLoopEmployeeLookup | null;
}

export interface AgenticLoopThreadsRepo {
  create(input: {
    companyId: string;
    kind: string;
    subject?: string;
    createdBy: string;
  }): string;
  addMember(input: {
    threadId: string;
    memberId: string;
    memberKind: string;
    roleInThread?: string;
  }): void;
}

export interface AgenticLoopMessagesRepoAppendInput {
  threadId: string;
  authorId: string;
  authorKind: 'user' | 'employee' | 'system';
  content: string;
  toolCalls?: unknown;
}

export interface AgenticLoopMessagesRepo {
  append(input: AgenticLoopMessagesRepoAppendInput): string;
}

export interface AgenticLoopRunsRepoStartInput {
  employeeId: string;
  provider: string;
  model: string;
  threadId?: string;
  kind?: 'work' | 'agentic' | 'copilot';
  runtimeProfileId?: string | null;
  /**
   * W3C-format trace ID propagated by the orchestrator that opened this
   * run. Threaded into `runs.start` and onto every event emitted during
   * the run so `runs.trace_id ⋈ events.trace_id` reconstructs the
   * end-to-end flow. Audit 2026-05-07 H4.
   */
  traceId?: string;
}

export interface AgenticLoopRunsRepoFinishInput extends TurnBill {
  status: 'success' | 'error' | 'cancelled';
  latencyMs: number;
  toolCallsCount?: number;
  error?: string;
}

export interface AgenticLoopRunsRepo {
  start(input: AgenticLoopRunsRepoStartInput): string;
  finish(id: string, input: AgenticLoopRunsRepoFinishInput): void;
}

export interface AgenticLoopEventBus {
  emit<T>(input: {
    type: EventType;
    companyId: string;
    actorId: string;
    actorKind: ActorKind;
    payload: T;
    /**
     * Optional W3C trace ID. Propagated to `events.trace_id` so the
     * dashboard can join `runs ⋈ events ON trace_id` for end-to-end
     * forensic reconstruction. Audit 2026-05-07 H4.
     */
    traceId?: string;
  }): DashboardEvent<T>;
}

export interface AgenticLoopOrchestratorLike {
  isCompanyPaused(companyId: string): boolean;
}

export interface AgenticLoopBudgets {
  /**
   * Operator-facing cap on tool-turn iterations (one LLM call + tool
   * dispatches per iteration). Default `DEFAULT_MAX_ITERATIONS = 8`.
   * Optional so existing callers passing only `{ maxSteps, maxTokens,
   * timeoutMs }` keep working — the service falls back to the default.
   * Audit 2026-05-07 H9.
   */
  maxIterations?: number;
  /**
   * Hard ceiling on emitted `LoopStep` entries (safety net for runaway
   * parallel fan-out within a single iteration). Default 64 — see
   * `LoopBudget` doc-comment in `@team-x/intelligence` for the dual-cap
   * rationale. Audit 2026-05-07 H9.
   */
  maxSteps: number;
  maxTokens: number;
  timeoutMs: number;
}

/**
 * Map the persisted Settings → Agentic Loop snapshot onto loop budgets.
 *
 * The UI's "Max Steps" (1–32, default 8) is an operator-facing count of
 * tool turns, which is the loop's `maxIterations` — NOT its `maxSteps`
 * (a step-entry ceiling: one turn emits 2–4 entries, so feeding 8 into
 * `maxSteps` would stop a run after 2–3 turns). The step-entry safety
 * net stays at `DEFAULT_MAX_STEPS`. Tokens and timeout map one-to-one.
 */
export function budgetsFromAgenticSettings(settings: {
  maxSteps: number;
  maxTokens: number;
  timeoutMs: number;
}): AgenticLoopBudgets {
  return {
    maxIterations: settings.maxSteps,
    maxSteps: DEFAULT_MAX_STEPS,
    maxTokens: settings.maxTokens,
    timeoutMs: settings.timeoutMs,
  };
}

export interface AgenticLoopResolvedComplete {
  complete: LoopCompleteFn;
  provider: string;
  model: string;
  /** The runtime profile it goes through, whose budget pays for the calls. */
  runtimeProfileId?: string | null;
  /**
   * What the run's model calls have cost until now, a stopped one included.
   * Without it the run costs what its steps add up to.
   */
  bill?: () => TurnBill;
}

export interface AgenticLoopLogger {
  warn(msg: string, err?: unknown): void;
  error(msg: string, err?: unknown): void;
}

export interface AgenticLoopServiceDeps {
  employeesRepo: AgenticLoopEmployeesRepo;
  threadsRepo: AgenticLoopThreadsRepo;
  messagesRepo: AgenticLoopMessagesRepo;
  runsRepo: AgenticLoopRunsRepo;
  budgetGovernance?: {
    assertExecutionAllowed(input: {
      companyId: string;
      employeeId?: string | null;
      runtimeProfileId?: string | null;
      executionKind: 'agentic';
    }): Promise<{ allowed: boolean; reason: string | null }>;
    trackRun(runId: string, spentUsd: () => number): void;
    recordRunSpend(runId: string): Promise<void>;
  };
  /** The last look before a model is called. */
  gate: Pick<ModelCallGate, 'isArchived' | 'assertOpen'>;
  bus: AgenticLoopEventBus;
  orchestrator: AgenticLoopOrchestratorLike;
  /**
   * Build the per-run tool registry. Receives the resolved actor employee
   * so the composition root can level-gate the write-side tools per
   * Phase 5 §7.1 (M32 T3). The composition root composes
   * `[...readSideTools(companyId), ...buildWriteSideTools(employee, ...)]`
   * — the loop itself is agnostic to which subset of tools is exposed.
   */
  buildTools(args: {
    companyId: string;
    signal: AbortSignal;
    employee: AgenticLoopEmployeeContext;
  }): readonly Tool[];
  /**
   * Resolve the provider + model + `LoopCompleteFn` for this run. Wrapping
   * `streamAgent` from the provider router happens here; the service
   * never touches the provider router directly.
   */
  resolveComplete(args: {
    companyId: string;
    systemAgentId: string;
  }): Promise<AgenticLoopResolvedComplete>;
  /**
   * Returns current budget caps; called once at each run start, so a
   * Settings change applies to the next run. Defaults to the intelligence
   * package's `DEFAULT_*` constants if omitted. The composition root
   * passes `budgetsFromAgenticSettings(settingsRepo.getAgentic())`.
   */
  getBudgets?(): AgenticLoopBudgets;
  /** Actor id used for the human user ("rocky" in Phase 1 single-user mode). */
  humanUserId: string;
  /** Subject prefix for the per-query thread. Defaults to `Copilot: `. */
  threadSubjectPrefix?: string;
  /** Poll interval for the orchestrator-pause gate. Defaults to 250ms. */
  pauseGatePollMs?: number;
  /** Injectable id generator + clock for tests. */
  newId?(): string;
  now?(): number;
  logger?: AgenticLoopLogger;
}

/** Public status shape. Mirrors `LoopStatus` plus a pre-loop `running`. */
export type AgenticLoopStatus =
  | 'running'
  | 'completed'
  | 'budget_exhausted'
  | 'failed'
  | 'canceled';

export interface AgenticLoopRunState {
  readonly runId: string;
  readonly threadId: string;
  readonly companyId: string;
  readonly systemAgentId: string;
  readonly provider: string;
  readonly model: string;
  readonly startedAt: number;
  endedAt: number | null;
  status: AgenticLoopStatus;
  answer: string | null;
  errorReason: string | null;
  errorMessage: string | null;
  steps: LoopStep[];
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  readonly bill?: () => TurnBill;
  toolCallsCount: number;
  /**
   * W3C-format trace ID generated at run-start. Threaded through every
   * `runs.*` write and every `bus.emit` for the duration of the run so
   * the dashboard can JOIN runs ↔ events on trace_id for end-to-end
   * forensic reconstruction. Audit 2026-05-07 H4.
   */
  readonly traceId: string;
}

export interface StartArgs {
  companyId: string;
  userText: string;
  /**
   * Explicit actor employee id. When omitted (the M31 default), resolves
   * to the company's `system-agent` pseudo-employee and the loop authors
   * messages + bus events under that identity. When provided, the service
   * looks the employee up via `employeesRepo.getById`, validates the
   * employee belongs to `companyId`, and hands the employee context to
   * `deps.buildTools` so the registry composer can level-gate the
   * write-side tool set per Phase 5 §7.1. Phase 5 — M32 T3.
   */
  employeeId?: string;
}

export interface StartResult {
  runId: string;
  threadId: string;
}

export interface AgenticLoopService {
  start(args: StartArgs): Promise<StartResult>;
  stop(runId: string): void;
  getRun(runId: string): AgenticLoopRunState | null;
  /**
   * Point-in-time projection of a run's persisted step history and its
   * terminal bus-event payload (when finished). Phase 5 — M32 T0 / F1.
   *
   * Shape matches the live bus stream exactly — each step is the same
   * `AgentStepPayload` the `agent.step` event emits, and `terminal`
   * latches to whichever of `agentic.completed` / `agentic.failed` the
   * `finishRun` helper would emit. The renderer hook merges the snapshot
   * with incoming bus events by `(runId, stepIndex)` to fix the race
   * where a fast provider completes before `ipc.events.onDashboard`
   * attaches — see `useAgentStepStream`.
   *
   * Returns `null` for unknown or evicted runs. Idempotent, no side-effects.
   */
  getRunSnapshot(runId: string): AgenticRunSnapshot | null;
  /**
   * Resolves when the background loop for `runId` terminates and all
   * terminal side-effects (runs.finish + agentic.completed|failed) have
   * fired. Resolves immediately with no-op if `runId` is unknown.
   */
  waitForRun(runId: string): Promise<void>;
  /** For a quit: aborts every open run, waits until each is closed, and refuses new ones. */
  stopAll(): Promise<void>;
}
