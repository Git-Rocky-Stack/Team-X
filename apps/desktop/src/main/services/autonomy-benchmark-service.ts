import {
  AUTONOMY_BENCHMARK_SCENARIO_IDS,
  type AutonomyBenchmarkMetrics,
  type AutonomyBenchmarkMode,
  type AutonomyBenchmarkReport,
  type AutonomyBenchmarkScenarioId,
  type AutonomyBenchmarkScenarioResult,
  type AutonomyBenchmarkSummary,
  type RuntimeProfileKind,
} from '@team-x/shared-types';
import { nanoid } from 'nanoid';

import {
  type AutonomyBenchmarkScenarioContext,
  BENCHMARK_MODE,
  assertCondition,
  formatUsd,
  metrics,
} from './autonomy-benchmark-harness.js';
import { SCENARIOS, SCENARIO_LABELS } from './autonomy-benchmark-scenarios.js';

export const AUTONOMY_BENCHMARK_DEFAULT_RUNTIME_KINDS = [
  'teamx-internal',
  'bash',
  'http',
  'codex',
  'claude-code',
] as const satisfies readonly RuntimeProfileKind[];

export interface CreateAutonomyBenchmarkServiceInput {
  createScenarioContext(input: {
    runtimeKind: RuntimeProfileKind;
    scenarioId: AutonomyBenchmarkScenarioId;
    mode: AutonomyBenchmarkMode;
  }): AutonomyBenchmarkScenarioContext | Promise<AutonomyBenchmarkScenarioContext>;
  now?: () => number;
}

export interface RunAutonomyBenchmarkInput {
  runtimeKinds?: RuntimeProfileKind[];
  scenarioIds?: AutonomyBenchmarkScenarioId[];
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return String(error);
}

function failedMetrics(): AutonomyBenchmarkMetrics {
  return metrics({
    successRate: 0,
    duplicateWorkRate: 1,
    artifactCompleteness: 0,
  });
}

function summarize(results: AutonomyBenchmarkScenarioResult[]): AutonomyBenchmarkSummary {
  const scenarioCount = results.length;
  const passedCount = results.filter((result) => result.status === 'passed').length;
  const failedCount = scenarioCount - passedCount;
  const staleRecoveryValues = results
    .map((result) => result.metrics.staleRecoveryMs)
    .filter((value): value is number => typeof value === 'number');
  const totalCost = results.reduce((total, result) => total + Number(result.metrics.costUsd), 0);
  const totalTokenCount = results.reduce((total, result) => total + result.metrics.tokenCount, 0);
  const operatorInterventions = results.reduce(
    (total, result) => total + result.metrics.operatorInterventions,
    0,
  );
  const mean = (values: number[]) =>
    values.length > 0 ? values.reduce((total, value) => total + value, 0) / values.length : 0;

  return {
    scenarioCount,
    passedCount,
    failedCount,
    successRate: scenarioCount > 0 ? passedCount / scenarioCount : 0,
    duplicateWorkRate: mean(results.map((result) => result.metrics.duplicateWorkRate)),
    meanLatencyMs: Math.round(mean(results.map((result) => result.metrics.latencyMs))),
    meanStaleRecoveryMs:
      staleRecoveryValues.length > 0 ? Math.round(mean(staleRecoveryValues)) : null,
    totalCostUsd: formatUsd(totalCost),
    totalTokenCount,
    operatorInterventions,
    artifactCompleteness: mean(results.map((result) => result.metrics.artifactCompleteness)),
  };
}

export function createAutonomyBenchmarkService({
  createScenarioContext,
  now = Date.now,
}: CreateAutonomyBenchmarkServiceInput) {
  return {
    async run(input: RunAutonomyBenchmarkInput = {}): Promise<AutonomyBenchmarkReport> {
      const runtimeKinds =
        input.runtimeKinds && input.runtimeKinds.length > 0
          ? input.runtimeKinds
          : [...AUTONOMY_BENCHMARK_DEFAULT_RUNTIME_KINDS];
      const scenarioIds =
        input.scenarioIds && input.scenarioIds.length > 0
          ? input.scenarioIds
          : [...AUTONOMY_BENCHMARK_SCENARIO_IDS];

      const results: AutonomyBenchmarkScenarioResult[] = [];
      for (const runtimeKind of runtimeKinds) {
        for (const scenarioId of scenarioIds) {
          let context: AutonomyBenchmarkScenarioContext | null = null;
          let startedAt = now();
          try {
            context = await createScenarioContext({
              runtimeKind,
              scenarioId,
              mode: BENCHMARK_MODE,
            });
            startedAt = context.now();
            const runner = SCENARIOS[scenarioId];
            assertCondition(runner, `No benchmark scenario runner registered for ${scenarioId}`);
            const scenarioMetrics = await runner(context);
            const endedAt = context.now();
            results.push({
              scenarioId,
              label: SCENARIO_LABELS[scenarioId],
              runtimeKind,
              mode: BENCHMARK_MODE,
              status: 'passed',
              startedAt,
              endedAt,
              metrics: scenarioMetrics,
              evidence: context.collectEvidence(),
              error: null,
            });
          } catch (error) {
            const endedAt = context?.now() ?? now();
            results.push({
              scenarioId,
              label: SCENARIO_LABELS[scenarioId],
              runtimeKind,
              mode: BENCHMARK_MODE,
              status: 'failed',
              startedAt,
              endedAt,
              metrics: failedMetrics(),
              evidence: context?.collectEvidence() ?? {
                eventTypes: [],
                sessionStatuses: [],
                checkoutStatuses: [],
                artifactCount: 0,
                toolCallCount: 0,
                notes: [],
              },
              error: toErrorMessage(error),
            });
          } finally {
            await context?.close?.();
          }
        }
      }

      return {
        id: `autonomy-benchmark-${nanoid()}`,
        generatedAt: now(),
        mode: BENCHMARK_MODE,
        runtimeKinds,
        scenarioIds,
        results,
        summary: summarize(results),
      };
    },
  };
}

export type AutonomyBenchmarkService = ReturnType<typeof createAutonomyBenchmarkService>;
