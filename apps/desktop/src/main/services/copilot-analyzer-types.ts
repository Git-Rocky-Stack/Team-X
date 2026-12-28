/** The analyzer's contract and what it needs from the rest of the app. */

import type {
  ActorKind,
  CopilotAnalyzedReason,
  CopilotCategory,
  CopilotCategoryWeights,
  DashboardEvent,
  EventType,
} from '@team-x/shared-types';

import type {
  CopilotInsightRow,
  CreateCopilotInsightInput,
  ListActiveFilter,
  UpsertContext,
  UpsertResult,
} from '../db/repos/copilot-insights.js';
import type { TurnBill } from '../orchestrator/turn-bill.js';

import type { ModelCallGate } from './model-call-gate.js';

export interface CopilotAnalyzerEmployeesRepo {
  findSystemByRoleId(companyId: string, roleId: string): { id: string } | null;
}

export interface CopilotAnalyzerRunsRepoStartInput {
  employeeId: string;
  provider: string;
  model: string;
  threadId?: string;
  kind?: 'work' | 'agentic' | 'copilot';
  runtimeProfileId?: string | null;
  /**
   * W3C-format trace ID — mirrors `StartRunInput.traceId` so the analyzer's
   * DI surface can propagate H4 trace correlation. Audit 2026-05-07 H4.
   */
  traceId?: string;
}

export interface CopilotAnalyzerRunsRepoFinishInput {
  status: 'success' | 'error' | 'cancelled';
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  costUsd: string;
  toolCallsCount?: number;
  error?: string;
}

export interface CopilotAnalyzerRunsRepo {
  start(input: CopilotAnalyzerRunsRepoStartInput): string;
  finish(id: string, input: CopilotAnalyzerRunsRepoFinishInput): void;
}

export interface CopilotAnalyzerInsightsRepo {
  listActive(filter: ListActiveFilter): CopilotInsightRow[];
  upsertWithDedup(draft: CreateCopilotInsightInput, ctx?: UpsertContext): UpsertResult;
  expireStale(now: number, companyId: string): number;
  /** The rows the next `expireStale` deletes, for one `copilot.expired` event each. */
  listStale(now: number, companyId: string): CopilotInsightRow[];
}

export interface CopilotAnalyzerEventWindow {
  snapshot(companyId: string): DashboardEvent[];
}

export interface CopilotAnalyzerCompaniesRepo {
  list(): Array<{ id: string; name: string }>;
}

export interface CopilotAnalyzerEventBus {
  emit<T>(input: {
    type: EventType;
    companyId: string;
    actorId: string;
    actorKind: ActorKind;
    payload: T;
    /**
     * Optional W3C trace ID — mirrors `EmitInput.traceId` on the real bus so
     * the analyzer's DI surface can propagate H4 trace correlation to
     * `events.trace_id`. Audit 2026-05-07 H4.
     */
    traceId?: string;
  }): DashboardEvent<T>;
}

export interface CopilotAnalyzerOrchestratorLike {
  isCompanyPaused(companyId: string): boolean;
}

export interface CopilotAnalyzerSettings {
  /** Whether the analyzer is enabled for this company. False → tick short-circuits. */
  enabled: boolean;
  /** Interval in minutes between scheduled ticks. Clamp [1, 60] lives in T7 settings. */
  intervalMinutes: number;
  /** Subset of categories the analyzer is allowed to propose. Empty = nothing emitted. */
  categories: readonly CopilotCategory[];
  /**
   * Feedback-derived category multipliers; default 1.0 for every
   * category. Lowered manually via `settings.setCopilotWeights` (the
   * advisory path the dismiss handler returns as `feedbackSuggestion`),
   * or automatically when the `autoApplyDismissalFeedback` toggle is ON: the
   * dismiss handler then stores the new weights and emits
   * `copilot.weights.changed` with the system-copilot actor.
   */
  categoryWeights: CopilotCategoryWeights;
}

export interface CopilotAnalyzerCompleteRequest {
  system: string;
  user: string;
  signal: AbortSignal;
}

export interface CopilotAnalyzerCompleteResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  provider: string;
  model: string;
}

export type CopilotAnalyzerCompleteFn = (
  req: CopilotAnalyzerCompleteRequest,
) => Promise<CopilotAnalyzerCompleteResult>;

export interface CopilotAnalyzerResolvedComplete {
  complete: CopilotAnalyzerCompleteFn;
  provider: string;
  model: string;
  /** The runtime profile it goes through, whose budget pays for the calls. */
  runtimeProfileId?: string | null;
  /**
   * What the analysis has cost until now, a stopped call included. Without it,
   * it costs what its replies add up to.
   */
  bill?: () => TurnBill;
}

export interface CopilotAnalyzerLogger {
  warn(msg: string, err?: unknown): void;
  error(msg: string, err?: unknown): void;
}

export interface CopilotAnalyzerServiceDeps {
  companiesRepo: CopilotAnalyzerCompaniesRepo;
  employeesRepo: CopilotAnalyzerEmployeesRepo;
  runsRepo: CopilotAnalyzerRunsRepo;
  budgetGovernance?: {
    assertExecutionAllowed(input: {
      companyId: string;
      employeeId?: string | null;
      runtimeProfileId?: string | null;
      executionKind: 'copilot';
    }): Promise<{ allowed: boolean; reason: string | null }>;
    trackRun(runId: string, spentUsd: () => number): void;
    recordRunSpend(runId: string): Promise<void>;
  };
  copilotInsightsRepo: CopilotAnalyzerInsightsRepo;
  copilotEventWindow: CopilotAnalyzerEventWindow;
  /** The last look before a model is called. */
  gate: Pick<ModelCallGate, 'isArchived' | 'assertOpen'>;
  bus: CopilotAnalyzerEventBus;
  orchestrator: CopilotAnalyzerOrchestratorLike;
  /**
   * Resolve provider + model + non-streaming complete fn for the
   * system-copilot actor. Mirror of AgenticLoopService.resolveComplete.
   * In test mode, the composition root wires a canned function that
   * returns scripted JSON text.
   */
  resolveComplete(args: {
    companyId: string;
    systemCopilotId: string;
  }): Promise<CopilotAnalyzerResolvedComplete>;
  /**
   * Per-company settings snapshot. T4 defaults to `{ enabled: true,
   * intervalMinutes: 5, categories: COPILOT_CATEGORIES }` when the
   * settings repo is absent. T7 wires the real settings-repo read.
   */
  getSettings?(companyId: string): CopilotAnalyzerSettings;
  /** Optional clock + id injectors for tests. */
  now?(): number;
  newId?(): string;
  /** Poll interval for the orchestrator-pause gate. Defaults to 250ms. */
  pauseGatePollMs?: number;
  /** Injectable setInterval for tests. Defaults to global setInterval. */
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
  logger?: CopilotAnalyzerLogger;
}

export interface CopilotAnalyzerTickResult {
  runId: string;
  reason: CopilotAnalyzedReason;
  insightsProposed: number;
  insightsGenerated: number;
  insightsMerged: number;
  insightsExpired: number;
  /**
   * H13 (audit 2026-05-07): count of `critical`-severity drafts the
   * model emitted in this tick (pre-ceiling, pre-weight). 0 on every
   * early-exit path. Surfaces over-eager severity inflation to ops.
   */
  criticalProposed: number;
  /**
   * H13 (audit 2026-05-07): count of `critical` drafts that hit the
   * `MAX_CRITICAL_DRAFTS_PER_TICK` ceiling and were downgraded to
   * `warning` before persistence. 0 on every early-exit path.
   */
  criticalDowngraded: number;
  status: 'success' | 'error' | 'cancelled';
  errorMessage: string | null;
}

export interface CopilotAnalyzerService {
  start(companyId: string): void;
  stop(companyId: string): void;
  /**
   * Stop every per-company schedule + abort every in-flight tick.
   * Called on app teardown — mirrors the per-instance equivalent on
   * AgenticLoopService (implicit in nulling the handle) but keeps the
   * analyzer's internal timer map closed.
   */
  /** Resolves once the analyses that were running have ended. None starts after it. */
  stopAll(): Promise<void>;
  tick(
    companyId: string,
    opts?: { reason?: CopilotAnalyzedReason },
  ): Promise<CopilotAnalyzerTickResult>;
  getLastAnalysisAt(companyId: string): number | null;
  restart(companyId: string): void;
}
