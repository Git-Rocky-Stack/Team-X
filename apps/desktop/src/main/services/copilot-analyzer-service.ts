/**
 * Turns the recent events of a workspace into Copilot insights: on a schedule,
 * after telling events, and when asked. An analysis never throws. How it ended
 * is in its result and in the `copilot.analyzed` event.
 */

import {
  COPILOT_CATEGORY_WEIGHTS_DEFAULT,
  type CopilotAnalyzedPayload,
  type CopilotAnalyzedReason,
  type CopilotCategory,
  type CopilotExpiredPayload,
  type CopilotInsightPayload,
  type EventType,
  generateTraceId,
} from '@team-x/shared-types';

import { COPILOT_CATEGORIES } from '../db/repos/copilot-insights.js';
import { AppClosingError, TurnStoppedError } from '../orchestrator/turn-abort.js';
import type { TurnBill } from '../orchestrator/turn-bill.js';

import type {
  CopilotAnalyzerLogger,
  CopilotAnalyzerResolvedComplete,
  CopilotAnalyzerService,
  CopilotAnalyzerServiceDeps,
  CopilotAnalyzerSettings,
  CopilotAnalyzerTickResult,
} from './copilot-analyzer-types.js';
import {
  type InsightDraft,
  applyCriticalCeiling,
  clampExpiresInHours,
  parseDrafts,
  runnableAction,
  weightInsightDrafts,
} from './copilot-drafts.js';
import { buildAnalysisPrompt, buildNudgePrompt } from './copilot-prompts.js';
import { type ModelCallPayer, askBudgets, waitForModelCall } from './model-call-gate.js';
import { unlessAborted } from './unless-aborted.js';

const DEFAULT_INTERVAL_MINUTES = 5;
const HOUR_MS = 60 * 60 * 1000;

function defaultSettings(): CopilotAnalyzerSettings {
  return {
    enabled: true,
    intervalMinutes: DEFAULT_INTERVAL_MINUTES,
    categories: COPILOT_CATEGORIES as readonly CopilotCategory[],
    categoryWeights: COPILOT_CATEGORY_WEIGHTS_DEFAULT,
  };
}

/** Format a float `costUsd` as the `numeric(18,6)` string the runs table expects. */
function formatCostUsd(costUsd: number): string {
  return Number.isFinite(costUsd) ? costUsd.toFixed(6) : '0.000000';
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

type TickResult = CopilotAnalyzerTickResult;
type AnalysisPrompt = ReturnType<typeof buildAnalysisPrompt>;
type TickUsage = Pick<CopilotAnalyzedPayload, 'tokensIn' | 'tokensOut' | 'costUsd'>;
type TickCounts = Pick<
  TickResult,
  | 'insightsProposed'
  | 'insightsGenerated'
  | 'insightsMerged'
  | 'criticalProposed'
  | 'criticalDowngraded'
>;

const NO_USAGE: TickUsage = { tokensIn: 0, tokensOut: 0, costUsd: 0 };
const NO_INSIGHTS: TickCounts = {
  insightsProposed: 0,
  insightsGenerated: 0,
  insightsMerged: 0,
  criticalProposed: 0,
  criticalDowngraded: 0,
};

/** One analysis. Its trace id is on the run and on every event, so Audit can show them together. */
interface Tick {
  readonly companyId: string;
  /** The Copilot employee, or the company until that one is found. */
  actorId: string;
  readonly runId: string;
  readonly traceId: string;
  readonly startedAt: number;
  readonly reason: CopilotAnalyzedReason;
  readonly signal: AbortSignal;
  readonly settings: CopilotAnalyzerSettings;
  expired: number;
}

/** What is left out went as planned: a success, for the reason it was started. */
interface TickOutcome {
  status?: TickResult['status'];
  reason?: CopilotAnalyzedReason;
  errorMessage?: string;
  counts?: TickCounts;
}

const SYSTEM_COPILOT_ROLE_ID = 'system-copilot';

type Payer = ModelCallPayer & { executionKind: 'copilot' };

export function createCopilotAnalyzerService(
  deps: CopilotAnalyzerServiceDeps,
): CopilotAnalyzerService {
  const now = deps.now ?? Date.now;
  const logger: CopilotAnalyzerLogger = deps.logger ?? {
    warn: (m, e) => console.warn(m, e),
    error: (m, e) => console.error(m, e),
  };
  const getSettings = deps.getSettings ?? ((): CopilotAnalyzerSettings => defaultSettings());
  const newId = deps.newId ?? ((): string => `tick-${Math.random().toString(36).slice(2, 10)}`);
  const setIntervalFn = deps.setInterval ?? setInterval;
  const clearIntervalFn = deps.clearInterval ?? clearInterval;

  /** Timers of the workspaces that are analyzed on a schedule. */
  const schedules = new Map<string, NodeJS.Timeout>();
  /** When each workspace was last analyzed. */
  const lastAnalyzedAt = new Map<string, number>();
  /** The analysis running now, at most one per workspace. */
  const inflight = new Map<string, { stop: AbortController; result: Promise<TickResult> }>();
  let isClosing = false;

  /** Asked while one is running, the caller gets the result of that one. */
  function runTick(companyId: string, reason: CopilotAnalyzedReason): Promise<TickResult> {
    const running = inflight.get(companyId);
    if (running) return running.result;
    if (isClosing) return Promise.reject(new AppClosingError());
    const stop = new AbortController();
    const tick: Tick = {
      companyId,
      actorId: companyId,
      runId: newId(),
      traceId: generateTraceId(),
      startedAt: now(),
      reason,
      signal: stop.signal,
      settings: getSettings(companyId),
      expired: 0,
    };
    const result = analyze(tick).finally(() => inflight.delete(companyId));
    inflight.set(companyId, { stop, result });
    return result;
  }

  async function analyze(tick: Tick): Promise<TickResult> {
    const { companyId, settings } = tick;
    if (!settings.enabled || settings.categories.length === 0) return endTick(tick);

    const copilot = deps.employeesRepo.findSystemByRoleId(companyId, SYSTEM_COPILOT_ROLE_ID);
    if (!copilot) {
      logger.warn(`[copilot-analyzer] company ${companyId} has no Copilot employee`);
      return endTick(tick, { status: 'error', errorMessage: 'system-copilot missing' });
    }
    tick.actorId = copilot.id;

    const payer: Payer = { companyId, employeeId: copilot.id, executionKind: 'copilot' };
    try {
      await unlessAborted(askBudgets(deps, payer), tick.signal);
    } catch (err) {
      return endTick(tick, failureOf(tick, err));
    }
    // Skipped rather than held back: the next scheduled analysis sees the newer events.
    if (deps.orchestrator.isCompanyPaused(companyId)) {
      return endTick(tick, { reason: 'company_paused' });
    }

    expireOldInsights(tick);
    const prompt = buildAnalysisPrompt({
      events: deps.copilotEventWindow.snapshot(companyId),
      activeInsights: deps.copilotInsightsRepo.listActive({ companyId, now: tick.startedAt }),
      companyContext: {
        name: deps.companiesRepo.list().find((c) => c.id === companyId)?.name ?? companyId,
      },
      categories: settings.categories,
    });

    let model: CopilotAnalyzerResolvedComplete;
    let caller: Payer;
    try {
      const resolving = deps.resolveComplete({ companyId, systemCopilotId: copilot.id });
      model = await unlessAborted(resolving, tick.signal);
      caller = { ...payer, runtimeProfileId: model.runtimeProfileId ?? null };
      // Finding the provider took a while.
      await waitForModelCall(deps, caller, tick.signal);
    } catch (err) {
      if (!tick.signal.aborted) logger.error('[copilot-analyzer] the model is not available', err);
      return endTick(tick, failureOf(tick, err));
    }
    return runModel(tick, prompt, model, caller);
  }

  const failureOf = (tick: Tick, err: unknown): TickOutcome =>
    tick.signal.aborted
      ? { status: 'cancelled', errorMessage: 'Tick canceled' }
      : { status: 'error', errorMessage: messageOf(err) };

  async function runModel(
    tick: Tick,
    prompt: AnalysisPrompt,
    model: CopilotAnalyzerResolvedComplete,
    caller: Payer,
  ): Promise<TickResult> {
    const runRowId = startRun(tick, model);
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: 0 };
    // Only calls that have ended: for one that still runs there is no more than an estimate.
    if (runRowId) deps.budgetGovernance?.trackRun(runRowId, () => usage.costUsd);
    const ask = async (request: AnalysisPrompt): Promise<string> => {
      await waitForModelCall(deps, caller, tick.signal);
      const answering = model.complete({ ...request, signal: tick.signal });
      const reply = await unlessAborted(answering, tick.signal);
      usage.tokensIn += reply.promptTokens;
      usage.tokensOut += reply.completionTokens;
      usage.costUsd += reply.costUsd;
      return reply.text;
    };

    let outcome: TickOutcome;
    try {
      const reply = await ask(prompt);
      // One more try when the reply is not the list that was asked for.
      const drafts = parseDrafts(reply) ?? parseDrafts(await ask(buildNudgePrompt(prompt, reply)));
      outcome = drafts ? { counts: storeInsights(tick, drafts) } : { reason: 'malformed_output' };
    } catch (err) {
      if (!tick.signal.aborted) logger.error('[copilot-analyzer] tick failed', err);
      outcome = failureOf(tick, err);
    }

    // A call that was stopped or failed gave no reply, but it is on the bill.
    const bill = model.bill?.() ?? {
      promptTokens: usage.tokensIn,
      completionTokens: usage.tokensOut,
      costUsd: formatCostUsd(usage.costUsd),
    };
    // It counts as this until it is stored, which can fail.
    usage.costUsd = Number(bill.costUsd);
    if (runRowId) await finishRun(tick, runRowId, outcome, bill);
    lastAnalyzedAt.set(tick.companyId, now());
    return endTick(tick, {
      ...outcome,
      usage: {
        tokensIn: bill.promptTokens,
        tokensOut: bill.completionTokens,
        costUsd: usage.costUsd,
      },
    });
  }

  /** Null when the row could not be written: the analysis is worth more than its telemetry. */
  function startRun(tick: Tick, model: CopilotAnalyzerResolvedComplete): string | null {
    try {
      return deps.runsRepo.start({
        employeeId: tick.actorId,
        provider: model.provider,
        model: model.model,
        kind: 'copilot',
        traceId: tick.traceId,
        runtimeProfileId: model.runtimeProfileId,
      });
    } catch (err) {
      logger.warn('[copilot-analyzer] runs.start failed', err);
      return null;
    }
  }

  async function finishRun(
    tick: Tick,
    runRowId: string,
    outcome: TickOutcome,
    bill: TurnBill,
  ): Promise<void> {
    try {
      deps.runsRepo.finish(runRowId, {
        status: outcome.status ?? 'success',
        ...bill,
        latencyMs: now() - tick.startedAt,
        error: outcome.errorMessage,
      });
    } catch (err) {
      logger.warn('[copilot-analyzer] runs.finish failed', err);
    }
    // A stopped run counts too: what it used until then was billed.
    try {
      await deps.budgetGovernance?.recordRunSpend(runRowId);
    } catch (err) {
      logger.warn('[copilot-analyzer] budget recordRunSpend failed', err);
    }
  }

  /** Done before the prompt is built, so the model is not told about insights that are over. */
  function expireOldInsights(tick: Tick): void {
    try {
      for (const row of deps.copilotInsightsRepo.listStale(tick.startedAt, tick.companyId)) {
        emit<CopilotExpiredPayload>(tick, 'copilot.expired', {
          insightId: row.id,
          runId: tick.runId,
          category: row.category as CopilotCategory,
          title: row.title,
        });
      }
      tick.expired = deps.copilotInsightsRepo.expireStale(tick.startedAt, tick.companyId);
    } catch (err) {
      logger.warn('[copilot-analyzer] expiry sweep failed', err);
    }
  }

  /**
   * Keeps the drafts worth keeping. The cap on critical ones comes before the
   * person's weights, so a weight cannot bring back what the cap took away. A
   * draft that repeats an insight that still stands is merged without an event.
   */
  function storeInsights(tick: Tick, drafts: readonly InsightDraft[]): TickCounts {
    const { categories, categoryWeights } = tick.settings;
    const capped = applyCriticalCeiling(drafts.filter((d) => categories.includes(d.category)));
    const counts: TickCounts = {
      insightsProposed: drafts.length,
      insightsGenerated: 0,
      insightsMerged: 0,
      criticalProposed: capped.criticalProposed,
      criticalDowngraded: capped.criticalDowngraded,
    };
    for (const draft of weightInsightDrafts(capped.drafts, categoryWeights)) {
      const expiresAt = tick.startedAt + clampExpiresInHours(draft.expiresInHours) * HOUR_MS;
      const action = runnableAction(draft);
      try {
        const stored = deps.copilotInsightsRepo.upsertWithDedup(
          {
            companyId: tick.companyId,
            category: draft.category,
            severity: draft.severity,
            title: draft.title,
            detail: draft.body,
            actionSuggestion: draft.actionSuggestion ?? null,
            actionIntent: action?.intent ?? null,
            actionEntitiesJson: action ? JSON.stringify(action.entities) : null,
            expiresAt,
            now: tick.startedAt,
          },
          { now: tick.startedAt },
        );
        if (stored.merged) {
          counts.insightsMerged += 1;
          continue;
        }
        counts.insightsGenerated += 1;
        emit<CopilotInsightPayload>(tick, 'copilot.insight', {
          insightId: stored.id,
          runId: tick.runId,
          category: draft.category,
          severity: draft.severity,
          title: draft.title,
          expiresAt,
        });
      } catch (err) {
        logger.warn('[copilot-analyzer] an insight could not be stored', err);
      }
    }
    return counts;
  }

  /** Every analysis ends here, also one that found nothing to do, so the screen can say so. */
  function endTick(tick: Tick, outcome: TickOutcome & { usage?: TickUsage } = {}): TickResult {
    const summary = {
      runId: tick.runId,
      reason: outcome.reason ?? tick.reason,
      ...(outcome.counts ?? NO_INSIGHTS),
      insightsExpired: tick.expired,
    };
    emit<CopilotAnalyzedPayload>(tick, 'copilot.analyzed', {
      ...summary,
      ...(outcome.usage ?? NO_USAGE),
      durationMs: now() - tick.startedAt,
      errorMessage: outcome.errorMessage ?? null,
    });
    return {
      ...summary,
      status: outcome.status ?? 'success',
      errorMessage: outcome.errorMessage ?? null,
    };
  }

  function emit<T>(tick: Tick, type: EventType, payload: T): void {
    const { companyId, actorId, traceId } = tick;
    try {
      deps.bus.emit<T>({ type, companyId, actorId, actorKind: 'employee', payload, traceId });
    } catch (err) {
      logger.warn(`[copilot-analyzer] ${type} emit failed`, err);
    }
  }

  function start(companyId: string): void {
    if (schedules.has(companyId)) return;
    const settings = getSettings(companyId);
    const intervalMs = Math.max(1, settings.intervalMinutes) * 60 * 1000;
    const timer = setIntervalFn(() => {
      runTick(companyId, 'scheduled').catch((err) => {
        logger.error('[copilot-analyzer] scheduled tick rejected (unreachable)', err);
      });
    }, intervalMs);
    schedules.set(companyId, timer);
  }

  function stop(companyId: string): void {
    const timer = schedules.get(companyId);
    if (timer) {
      clearIntervalFn(timer);
      schedules.delete(companyId);
    }
    inflight.get(companyId)?.stop.abort(new TurnStoppedError());
  }

  function restart(companyId: string): void {
    stop(companyId);
    start(companyId);
  }

  async function stopAll(): Promise<void> {
    isClosing = true;
    for (const timer of schedules.values()) {
      clearIntervalFn(timer);
    }
    schedules.clear();
    const running = [...inflight.values()];
    for (const { stop } of running) stop.abort(new AppClosingError());
    await Promise.all(running.map(({ result }) => result));
  }

  function tick(companyId: string, opts?: { reason?: CopilotAnalyzedReason }): Promise<TickResult> {
    return runTick(companyId, opts?.reason ?? 'manual');
  }

  function getLastAnalysisAt(companyId: string): number | null {
    return lastAnalyzedAt.get(companyId) ?? null;
  }

  return { start, stop, stopAll, tick, getLastAnalysisAt, restart };
}
