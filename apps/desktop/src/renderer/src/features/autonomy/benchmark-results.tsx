import type {
  AutonomyBenchmarkReport,
  AutonomyBenchmarkScenarioResult,
} from '@team-x/shared-types';
import { useState } from 'react';

import { SCENARIO_LABELS, resultGrid } from './benchmark-labels.js';
import { BenchmarkResultDetail } from './benchmark-result-detail.js';
import { runtimeKindLabel } from './runtime-labels.js';

import { Glass, Lamp, Plate, Readout } from '@/components/console/index.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { formatDuration, formatUsd } from '@/lib/format.js';

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

function ResultCell({
  result,
  onOpen,
}: { result: AutonomyBenchmarkScenarioResult; onOpen: () => void }) {
  const passed = result.status === 'passed';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${SCENARIO_LABELS[result.scenarioId]} on ${runtimeKindLabel(result.runtimeKind)}: ${passed ? 'pass' : 'fail'}`}
      className="rounded-inset hover:brightness-125"
      data-autonomy-benchmark-result={result.scenarioId}
    >
      <Lamp label={passed ? 'Pass' : 'Fail'} tone={passed ? 'go' : 'fault'} />
    </button>
  );
}

/** Every scenario against every runtime it ran on. A cell opens the evidence behind it. */
export function BenchmarkResults({ report }: { report: AutonomyBenchmarkReport }) {
  const [open, setOpen] = useState<AutonomyBenchmarkScenarioResult | null>(null);
  const { summary } = report;
  return (
    <Plate title="Results" bodyClassName="space-y-6">
      <div className="flex flex-wrap gap-x-12 gap-y-4" data-autonomy-benchmark-summary="">
        <Readout
          label="Passed"
          value={`${summary.passedCount} of ${summary.scenarioCount}`}
          tone={summary.failedCount > 0 ? 'fault' : undefined}
        />
        <Readout label="Work done twice" value={percent(summary.duplicateWorkRate)} />
        <Readout label="Average time" value={formatDuration(summary.meanLatencyMs)} />
        <Readout
          label="Average recovery"
          value={formatDuration(summary.meanStaleRecoveryMs, 'Not tested')}
        />
        <Readout
          label="Simulated spend"
          value={formatUsd(summary.totalCostUsd)}
          hint={`${summary.totalTokenCount.toLocaleString()} tokens`}
        />
        <Readout
          label="Outputs recorded"
          value={percent(summary.artifactCompleteness)}
          hint={`${summary.operatorInterventions.toLocaleString()} needed a person`}
        />
      </div>
      <Glass className="overflow-x-auto" data-autonomy-benchmark-results="">
        <table className="data-table">
          <thead>
            <tr>
              <th>Scenario</th>
              {report.runtimeKinds.map((kind) => (
                <th key={kind} data-autonomy-benchmark-runtime-group={kind}>
                  {runtimeKindLabel(kind)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {resultGrid(report).map(({ scenarioId, results }) => (
              <tr key={scenarioId}>
                <td>{SCENARIO_LABELS[scenarioId]}</td>
                {report.runtimeKinds.map((kind) => {
                  const result = results.get(kind);
                  return (
                    <td key={kind}>
                      {result ? (
                        <ResultCell result={result} onOpen={() => setOpen(result)} />
                      ) : (
                        <Lamp label="Not run" />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Glass>
      <DetailSheet
        open={open !== null}
        onClose={() => setOpen(null)}
        label="Benchmark result"
        description="Timing and evidence for one scenario on one runtime."
      >
        {open ? <BenchmarkResultDetail result={open} onClose={() => setOpen(null)} /> : null}
      </DetailSheet>
    </Plate>
  );
}
