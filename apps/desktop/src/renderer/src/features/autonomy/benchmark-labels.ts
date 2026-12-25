import type {
  AutonomyBenchmarkReport,
  AutonomyBenchmarkScenarioId,
  AutonomyBenchmarkScenarioResult,
  RuntimeProfileKind,
} from '@team-x/shared-types';

export const SCENARIO_LABELS: Record<AutonomyBenchmarkScenarioId, string> = {
  'single-ticket-claim-completion': 'One ticket, start to finish',
  'race-for-one-ticket': 'Two workers, one ticket',
  'stale-worker-recovery': 'Worker stops responding',
  'budget-hard-stop-before-execution': 'Budget spent before the run',
  'budget-hard-stop-mid-run': 'Budget spent during the run',
  'missing-secret-failure': 'Secret is missing',
  'blocked-ticket-delegation': 'Blocked ticket handed on',
  'artifact-review-approval': 'Output waits for approval',
  'import-template-run-first-routine': 'Imported template, first routine',
  'reboot-resume-existing-checkpoint': 'Restart, then resume',
};

/** Results by scenario, then runtime, for a grid whose columns are the runtimes that ran. */
export function resultGrid(report: AutonomyBenchmarkReport): {
  scenarioId: AutonomyBenchmarkScenarioId;
  results: ReadonlyMap<RuntimeProfileKind, AutonomyBenchmarkScenarioResult>;
}[] {
  return report.scenarioIds.map((scenarioId) => ({
    scenarioId,
    results: new Map(
      report.results
        .filter((result) => result.scenarioId === scenarioId)
        .map((result) => [result.runtimeKind, result]),
    ),
  }));
}
