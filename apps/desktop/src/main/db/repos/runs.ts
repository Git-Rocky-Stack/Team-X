/**
 * Runs repository — one row per LLM call. Drives the Telemetry tab in
 * the live cockpit: tokens, latency, cost, tool-call count, pass/fail
 * status. Also the raw data for per-employee activity timelines.
 *
 * Lifecycle is two-phase:
 *
 * 1. `start({ employeeId, provider, model, threadId? })` — called by
 *    the orchestrator just before it dispatches the LLM call.
 *    Persists a row with status='running', zeros for every metric,
 *    `startedAt = Date.now()`, and `endedAt = null`. Returns the
 *    generated id.
 *
 * 2. `finish(id, metrics)` — called after the LLM call resolves (or
 *    rejects). Updates the row with final token counts, latency, cost,
 *    tool-call count, status ∈ { success | error | cancelled }, and
 *    stamps `endedAt = Date.now()`. Accepts an optional error string
 *    when status is 'error'. No-op on unknown id so orchestrator cleanup
 *    code paths don't need presence checks.
 *
 * Cost is stored as a decimal string (see schema.ts). Callers should
 * pass the cost as a pre-formatted string from telemetry-core's
 * calcCostUsd helper — not as a JS number, to preserve sub-cent precision.
 *
 * Cross-driver generic typing — same pattern as the other repos.
 */

import type { CostStatus, TelemetryRunKind } from '@team-x/shared-types';
import {
  type SQL,
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import { runBills } from '../schema-run-bills.js';
import { employees, messages, runs, threads } from '../schema.js';

export type RunRow = typeof runs.$inferSelect;
export type RunBillRow = typeof runBills.$inferSelect;

export type RunStatus = 'running' | 'success' | 'error' | 'cancelled';

export interface StartRunInput {
  employeeId: string;
  provider: string;
  model: string;
  threadId?: string;
  /**
   * Run discriminator — defaults to `work` (Phase 1 chat). `agentic`
   * for M31 loop runs, `copilot` for M33 analyzer ticks. Added by
   * migration 0012 (M33 T4). Writers that don't pass `kind` land in
   * the `work` bucket courtesy of the SQL DEFAULT, preserving the
   * Phase-1 telemetry shape.
   */
  kind?: 'work' | 'agentic' | 'copilot';
  /**
   * W3C-format trace ID propagated by the orchestrator that opened this
   * run. Persisted into `runs.trace_id` (migration 0035) so the dashboard
   * can JOIN runs ↔ events on `trace_id` for end-to-end forensic
   * reconstruction. Optional only because legacy callers and tests pre-H4
   * may not supply it; new orchestrator code MUST. Audit 2026-05-07 H4.
   */
  traceId?: string;
  /** The runtime profile the call goes through, whose budget pays for it. */
  runtimeProfileId?: string | null;
  /** The ticket the work is for, when the conversation is not the one about it. */
  ticketId?: string | null;
}

export interface FinishRunInput {
  status: 'success' | 'error' | 'cancelled';
  /**
   * Fresh (non-cached, non-cache-write) input tokens. With Anthropic
   * prompt caching enabled (C3, audit 2026-05-07), this is the
   * `response.usage.input_tokens` value the SDK already reports.
   */
  promptTokens: number;
  completionTokens: number;
  /**
   * Anthropic prompt-caching: tokens served from a previously cached
   * prefix this turn. Optional so non-cache-aware callers (Ollama,
   * OpenAI without caching) can keep calling without setting the
   * field. Defaults to 0 at the SQL layer.
   */
  cacheReadTokens?: number;
  /**
   * Anthropic prompt-caching: tokens written to the cache this turn.
   * Optional for the same reason as `cacheReadTokens`.
   */
  cacheWriteTokens?: number;
  latencyMs: number;
  /** Decimal string — pass through from telemetry-core.calcCostUsd(). */
  costUsd: string;
  /** Left out, it follows from whether the run's model has a price. */
  costStatus?: CostStatus;
  toolCallsCount?: number;
  error?: string;
}

export interface RecentRunRow {
  runId: string;
  threadId: string;
  threadSubject: string | null;
  employeeId: string;
  employeeName: string;
  employeeTitle: string;
  provider: string;
  model: string;
  status: RunStatus;
  error: string | null;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: string;
  costStatus: CostStatus;
  toolCallsCount: number;
  startedAt: number;
  endedAt: number | null;
  /** W3C trace ID — present iff the orchestrator that opened the run
      supplied one (i.e. all post-H4 / migration 0035 runs). */
  traceId: string | null;
}

export const INTERRUPTED_WORK_RUN_MESSAGE =
  "I couldn't complete that reply because the app was interrupted before the provider returned.";
export const INTERRUPTED_WORK_RUN_ERROR = 'app interrupted before completing work run';

/** Runs of the group whose price is unknown, so its cost leaves them out. */
const unpricedRuns = sql<number>`coalesce(sum(${runs.costStatus} = 'unknown'), 0)`.as(
  'unpriced_runs',
);

type RunsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export interface RunsRepoOptions {
  /** Whether the app knows what this model costs, free local models included. */
  isPriceKnown?(provider: string, model: string): boolean;
  /** Whether this provider runs on the person's own machine and costs nothing. */
  isFree?(provider: string): boolean;
}

function withRunKindCondition(
  conditions: SQL<unknown>[],
  kind: TelemetryRunKind | undefined,
): SQL<unknown>[] {
  if (kind !== undefined) {
    conditions.push(eq(runs.kind, kind));
  }
  return conditions;
}

export function createRunsRepo<TRunResult>(
  db: RunsDb<TRunResult>,
  { isPriceKnown = () => true, isFree = () => false }: RunsRepoOptions = {},
) {
  /** A run that did nothing cost nothing; any other run needs a price to be `known`. */
  function costStatusOf(id: string, input: FinishRunInput): CostStatus {
    if (input.costStatus) return input.costStatus;
    if (Number(input.costUsd) > 0) return 'known';
    const usedTokens =
      input.promptTokens +
      input.completionTokens +
      (input.cacheReadTokens ?? 0) +
      (input.cacheWriteTokens ?? 0);
    if (usedTokens === 0 && input.status !== 'success') return 'known';
    const run = db
      .select({ provider: runs.provider, model: runs.model })
      .from(runs)
      .where(eq(runs.id, id))
      .get();
    return !run || isPriceKnown(run.provider, run.model) ? 'known' : 'unknown';
  }

  return {
    /**
     * Open a new run row with status='running' and zero metrics.
     * Called immediately before dispatching an LLM call.
     */
    start(input: StartRunInput): string {
      const id = nanoid();
      db.insert(runs)
        .values({
          id,
          employeeId: input.employeeId,
          threadId: input.threadId ?? null,
          provider: input.provider,
          model: input.model,
          promptTokens: 0,
          completionTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          latencyMs: 0,
          costUsd: '0',
          toolCallsCount: 0,
          startedAt: Date.now(),
          endedAt: null,
          status: 'running',
          error: null,
          kind: input.kind ?? 'work',
          traceId: input.traceId ?? null,
        })
        .run();
      try {
        const { runtimeProfileId = null, ticketId = null } = input;
        db.insert(runBills).values({ runId: id, runtimeProfileId, ticketId }).run();
      } catch (err) {
        // Nobody could tell what it costs, or whom.
        db.delete(runs).where(eq(runs.id, id)).run();
        throw err;
      }
      return id;
    },

    /** Who pays for a run. Null for one that an older version of the app opened. */
    getBill(id: string): RunBillRow | null {
      return db.select().from(runBills).where(eq(runBills.runId, id)).get() ?? null;
    },

    /** The runs of a workspace that have ended and whose cost the budgets do not know yet. */
    listUnposted(companyId: string): string[] {
      return db
        .select({ id: runs.id })
        .from(runBills)
        .innerJoin(runs, eq(runs.id, runBills.runId))
        .innerJoin(employees, eq(employees.id, runs.employeeId))
        .where(
          and(
            isNull(runBills.postedAt),
            ne(runs.status, 'running'),
            eq(employees.companyId, companyId),
          ),
        )
        .all()
        .map(({ id }) => id);
    },

    markPosted(id: string): void {
      db.update(runBills).set({ postedAt: Date.now() }).where(eq(runBills.runId, id)).run();
    },

    /**
     * Close an existing run row with final metrics. No-op on unknown id
     * so orchestrator cleanup paths do not need presence checks on the
     * hot path.
     */
    finish(id: string, input: FinishRunInput): void {
      db.update(runs)
        .set({
          status: input.status,
          promptTokens: input.promptTokens,
          completionTokens: input.completionTokens,
          cacheReadTokens: input.cacheReadTokens ?? 0,
          cacheWriteTokens: input.cacheWriteTokens ?? 0,
          latencyMs: input.latencyMs,
          costUsd: input.costUsd,
          costStatus: costStatusOf(id, input),
          toolCallsCount: input.toolCallsCount ?? 0,
          endedAt: Date.now(),
          error: input.error ?? null,
        })
        .where(eq(runs.id, id))
        .run();
    },

    /** Return one run row by id, or null if it does not exist. */
    getById(id: string): RunRow | null {
      return db.select().from(runs).where(eq(runs.id, id)).get() ?? null;
    },

    /**
     * Closes the runs a crashed or killed app left `running`, and returns their
     * ids. Called once at startup, before anything can start a run, so every
     * open row belongs to an earlier process. What such a run cost is unknown
     * unless its model is free.
     */
    recoverInterruptedRuns(input: { now?: number } = {}): string[] {
      const recoveredAt = input.now ?? Date.now();
      const staleRows = db.select().from(runs).where(eq(runs.status, 'running')).all();

      for (const row of staleRows) {
        db.update(runs)
          .set({
            status: 'error',
            endedAt: recoveredAt,
            latencyMs: Math.max(0, recoveredAt - row.startedAt),
            error: INTERRUPTED_WORK_RUN_ERROR,
            costStatus: isFree(row.provider) ? 'known' : 'unknown',
          })
          .where(eq(runs.id, row.id))
          .run();

        if (row.kind === 'work' && row.threadId !== null) {
          db.update(messages)
            .set({ content: INTERRUPTED_WORK_RUN_MESSAGE })
            .where(
              and(
                eq(messages.threadId, row.threadId),
                eq(messages.authorId, row.employeeId),
                eq(messages.authorKind, 'employee'),
                eq(messages.content, ''),
                gte(messages.createdAt, row.startedAt - 1_000),
                lte(messages.createdAt, recoveredAt),
              ),
            )
            .run();
        }
      }

      return staleRows.map((row) => row.id);
    },

    /** Return every run row for a given employee. Phase 1 does not paginate. */
    listByEmployee(employeeId: string): RunRow[] {
      return db.select().from(runs).where(eq(runs.employeeId, employeeId)).all();
    },

    /**
     * Return every run row sharing the given W3C trace ID — typically a
     * single row, but the contract supports a 1:N shape so a future
     * orchestrator can attach multiple sub-runs to one logical trace
     * (e.g. an agentic loop that spawns a copilot side-call). Backed by
     * the `idx_runs_trace_id` index from migration 0035 so this query
     * is cheap on a large `runs` table. Audit 2026-05-07 H4.
     */
    listByTraceId(traceId: string): RunRow[] {
      return db.select().from(runs).where(eq(runs.traceId, traceId)).all();
    },

    /**
     * The newest `limit` runs of a workspace, and every older one that is still
     * in progress. Newest first. A call that a run makes on the side is a run
     * without a conversation: it is left out, so it takes no other run's place.
     */
    recentRuns(companyId: string, limit: number, kind?: TelemetryRunKind): RecentRunRow[] {
      const conditions = withRunKindCondition(
        [eq(employees.companyId, companyId), isNotNull(runs.threadId)],
        kind,
      );
      const newestFirst = [
        desc(sql`coalesce(${runs.endedAt}, ${runs.startedAt})`),
        desc(runs.startedAt),
      ];
      const newest = db
        .select({ id: runs.id })
        .from(runs)
        .innerJoin(employees, eq(runs.employeeId, employees.id))
        .where(and(...conditions))
        .orderBy(...newestFirst)
        .limit(limit);

      const rows = db
        .select({
          runId: runs.id,
          threadId: threads.id,
          threadSubject: threads.subject,
          employeeId: employees.id,
          employeeName: employees.name,
          employeeTitle: employees.title,
          provider: runs.provider,
          model: runs.model,
          status: runs.status,
          error: runs.error,
          promptTokens: runs.promptTokens,
          completionTokens: runs.completionTokens,
          cacheReadTokens: runs.cacheReadTokens,
          cacheWriteTokens: runs.cacheWriteTokens,
          costUsd: runs.costUsd,
          costStatus: runs.costStatus,
          toolCallsCount: runs.toolCallsCount,
          startedAt: runs.startedAt,
          endedAt: runs.endedAt,
          traceId: runs.traceId,
        })
        .from(runs)
        .innerJoin(employees, eq(runs.employeeId, employees.id))
        .innerJoin(threads, eq(runs.threadId, threads.id))
        .where(and(...conditions, or(eq(runs.status, 'running'), inArray(runs.id, newest))))
        .orderBy(...newestFirst)
        .all();

      return rows.map((row) => ({
        ...row,
        status: row.status as RunStatus,
        costStatus: row.costStatus as CostStatus,
      }));
    },

    // ------------------------------------------------------------------
    // Telemetry aggregates (Phase 3 — M17)
    // ------------------------------------------------------------------

    /**
     * Company-level summary stats. Counts every finished run: a cancelled one was billed too.
     * Returns zero-value record when no runs exist.
     */
    companyStats(companyId: string, kind?: TelemetryRunKind): CompanyStats {
      const conditions = withRunKindCondition(
        [
          sql`${runs.employeeId} IN (SELECT id FROM employees WHERE company_id = ${companyId})`,
          sql`${runs.status} IN ('success', 'error', 'cancelled')`,
        ],
        kind,
      );

      const rows = db
        .select({
          totalRuns: sql<number>`count(*)`.as('total_runs'),
          totalPromptTokens: sql<number>`coalesce(sum(${runs.promptTokens}), 0)`.as(
            'total_prompt_tokens',
          ),
          totalCompletionTokens: sql<number>`coalesce(sum(${runs.completionTokens}), 0)`.as(
            'total_completion_tokens',
          ),
          totalCostUsd: sql<string>`coalesce(sum(cast(${runs.costUsd} as real)), 0)`.as(
            'total_cost_usd',
          ),
          unpricedRuns,
          avgLatencyMs: sql<number>`coalesce(avg(${runs.latencyMs}), 0)`.as('avg_latency_ms'),
          totalToolCalls: sql<number>`coalesce(sum(${runs.toolCallsCount}), 0)`.as(
            'total_tool_calls',
          ),
        })
        .from(runs)
        .where(and(...conditions))
        .all();

      const row = rows[0];
      if (!row) {
        return {
          totalRuns: 0,
          totalTokens: 0,
          totalCostUsd: '0',
          unpricedRuns: 0,
          avgLatencyMs: 0,
          totalToolCalls: 0,
        };
      }
      return {
        totalRuns: Number(row.totalRuns),
        totalTokens: Number(row.totalPromptTokens) + Number(row.totalCompletionTokens),
        totalCostUsd: String(row.totalCostUsd),
        unpricedRuns: Number(row.unpricedRuns),
        avgLatencyMs: Math.round(Number(row.avgLatencyMs)),
        totalToolCalls: Number(row.totalToolCalls),
      };
    },

    /**
     * Daily time-series aggregation for a company. Returns one row per
     * calendar day of this computer within the date range, ordered oldest-first.
     * `fromMs` and `toMs` are epoch millis.
     */
    dailyUsage(
      companyId: string,
      fromMs: number,
      toMs: number,
      kind?: TelemetryRunKind,
    ): DailyUsageRow[] {
      const conditions = withRunKindCondition(
        [
          sql`${runs.employeeId} IN (SELECT id FROM employees WHERE company_id = ${companyId})`,
          sql`${runs.status} IN ('success', 'error', 'cancelled')`,
          gte(runs.startedAt, fromMs),
          lte(runs.startedAt, toMs),
        ],
        kind,
      );

      const rows = db
        .select({
          day: sql<string>`date(${runs.startedAt} / 1000, 'unixepoch', 'localtime')`.as('day'),
          totalRuns: sql<number>`count(*)`.as('total_runs'),
          promptTokens: sql<number>`coalesce(sum(${runs.promptTokens}), 0)`.as('prompt_tokens'),
          completionTokens: sql<number>`coalesce(sum(${runs.completionTokens}), 0)`.as(
            'completion_tokens',
          ),
          costUsd: sql<string>`coalesce(sum(cast(${runs.costUsd} as real)), 0)`.as('cost_usd'),
          unpricedRuns,
        })
        .from(runs)
        .where(and(...conditions))
        .groupBy(sql`day`)
        .orderBy(sql`day`)
        .all();

      return rows.map((r) => ({
        day: r.day,
        totalRuns: Number(r.totalRuns),
        promptTokens: Number(r.promptTokens),
        completionTokens: Number(r.completionTokens),
        totalTokens: Number(r.promptTokens) + Number(r.completionTokens),
        costUsd: String(r.costUsd),
        unpricedRuns: Number(r.unpricedRuns),
      }));
    },

    /**
     * Per-employee breakdown for a company. Returns one row per employee
     * who has at least one finished run.
     */
    employeeStats(companyId: string, kind?: TelemetryRunKind): EmployeeStatsRow[] {
      const conditions = withRunKindCondition(
        [
          sql`${runs.employeeId} IN (SELECT id FROM employees WHERE company_id = ${companyId})`,
          sql`${runs.status} IN ('success', 'error', 'cancelled')`,
        ],
        kind,
      );

      const rows = db
        .select({
          employeeId: runs.employeeId,
          totalRuns: sql<number>`count(*)`.as('total_runs'),
          promptTokens: sql<number>`coalesce(sum(${runs.promptTokens}), 0)`.as('prompt_tokens'),
          completionTokens: sql<number>`coalesce(sum(${runs.completionTokens}), 0)`.as(
            'completion_tokens',
          ),
          avgLatencyMs: sql<number>`coalesce(avg(${runs.latencyMs}), 0)`.as('avg_latency_ms'),
          costUsd: sql<string>`coalesce(sum(cast(${runs.costUsd} as real)), 0)`.as('cost_usd'),
          unpricedRuns,
          totalToolCalls: sql<number>`coalesce(sum(${runs.toolCallsCount}), 0)`.as(
            'total_tool_calls',
          ),
        })
        .from(runs)
        .where(and(...conditions))
        .groupBy(runs.employeeId)
        .orderBy(sql`total_runs DESC`)
        .all();

      return rows.map((r) => ({
        employeeId: r.employeeId,
        totalRuns: Number(r.totalRuns),
        totalTokens: Number(r.promptTokens) + Number(r.completionTokens),
        avgLatencyMs: Math.round(Number(r.avgLatencyMs)),
        costUsd: String(r.costUsd),
        unpricedRuns: Number(r.unpricedRuns),
        totalToolCalls: Number(r.totalToolCalls),
      }));
    },

    /**
     * Cost breakdown by provider and model for a company. Supports optional
     * date range filter. Returns rows ordered by cost descending.
     */
    costBreakdown(
      companyId: string,
      fromMs?: number,
      toMs?: number,
      kind?: TelemetryRunKind,
    ): CostBreakdownRow[] {
      const conditions = [
        sql`${runs.employeeId} IN (SELECT id FROM employees WHERE company_id = ${companyId})`,
        sql`${runs.status} IN ('success', 'error', 'cancelled')`,
      ];
      if (fromMs !== undefined) conditions.push(gte(runs.startedAt, fromMs));
      if (toMs !== undefined) conditions.push(lte(runs.startedAt, toMs));
      withRunKindCondition(conditions, kind);

      const rows = db
        .select({
          provider: runs.provider,
          model: runs.model,
          totalRuns: sql<number>`count(*)`.as('total_runs'),
          promptTokens: sql<number>`coalesce(sum(${runs.promptTokens}), 0)`.as('prompt_tokens'),
          completionTokens: sql<number>`coalesce(sum(${runs.completionTokens}), 0)`.as(
            'completion_tokens',
          ),
          costUsd: sql<string>`coalesce(sum(cast(${runs.costUsd} as real)), 0)`.as('cost_usd'),
          unpricedRuns,
        })
        .from(runs)
        .where(and(...conditions))
        .groupBy(runs.provider, runs.model)
        .orderBy(sql`cost_usd DESC`)
        .all();

      return rows.map((r) => ({
        provider: r.provider,
        model: r.model,
        totalRuns: Number(r.totalRuns),
        totalTokens: Number(r.promptTokens) + Number(r.completionTokens),
        costUsd: String(r.costUsd),
        unpricedRuns: Number(r.unpricedRuns),
      }));
    },
  };
}

// ------------------------------------------------------------------
// Telemetry aggregate result types
// ------------------------------------------------------------------

export interface CompanyStats {
  totalRuns: number;
  totalTokens: number;
  totalCostUsd: string;
  /** Runs whose price is unknown, so the cost leaves them out. */
  unpricedRuns: number;
  avgLatencyMs: number;
  totalToolCalls: number;
}

export interface DailyUsageRow {
  day: string;
  totalRuns: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: string;
  /** Runs whose price is unknown, so the cost leaves them out. */
  unpricedRuns: number;
}

export interface EmployeeStatsRow {
  employeeId: string;
  totalRuns: number;
  totalTokens: number;
  avgLatencyMs: number;
  costUsd: string;
  /** Runs whose price is unknown, so the cost leaves them out. */
  unpricedRuns: number;
  totalToolCalls: number;
}

export interface CostBreakdownRow {
  provider: string;
  model: string;
  totalRuns: number;
  totalTokens: number;
  costUsd: string;
  /** Runs in this row whose price is unknown, so `costUsd` leaves them out. */
  unpricedRuns: number;
}

export type RunsRepo = ReturnType<typeof createRunsRepo>;
