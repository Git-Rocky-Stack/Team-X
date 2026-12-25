import type { AutonomyBenchmarkScenarioResult } from '@team-x/shared-types';

import { SCENARIO_LABELS } from './benchmark-labels.js';
import { runtimeKindLabel } from './runtime-labels.js';

import {
  DetailBody,
  DetailFacts,
  DetailHeader,
  DetailSection,
  Lamp,
} from '@/components/console/index.js';
import { formatDuration, formatUsd, humanize } from '@/lib/format.js';

interface BenchmarkResultDetailProps {
  result: AutonomyBenchmarkScenarioResult;
  onClose: () => void;
}

export function BenchmarkResultDetail({ result, onClose }: BenchmarkResultDetailProps) {
  const { metrics, evidence, error } = result;
  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={SCENARIO_LABELS[result.scenarioId]}
        onClose={onClose}
        meta={
          <>
            {result.status === 'passed' ? (
              <Lamp label="Pass" tone="go" />
            ) : (
              <Lamp label="Fail" tone="fault" />
            )}
            <span>{runtimeKindLabel(result.runtimeKind)}</span>
          </>
        }
      />
      <DetailBody>
        {error ? <p className="break-words text-body text-fault">{error}</p> : null}
        {evidence.notes.length > 0 ? (
          <div className="space-y-2 text-body">
            {evidence.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        ) : null}
        <DetailFacts
          facts={[
            { label: 'Time', value: formatDuration(metrics.latencyMs) },
            { label: 'Tokens', value: metrics.tokenCount.toLocaleString() },
            { label: 'Simulated spend', value: formatUsd(metrics.costUsd) },
          ]}
        />
        <DetailSection title="Evidence">
          <DetailFacts
            facts={[
              { label: 'Events', value: evidence.eventTypes.length.toLocaleString() },
              { label: 'Tool calls', value: evidence.toolCallCount.toLocaleString() },
              { label: 'Artifacts', value: evidence.artifactCount.toLocaleString() },
              {
                label: 'Ticket was',
                value: humanize(evidence.checkoutStatuses.join(', ')) || 'Never held',
              },
            ]}
          />
        </DetailSection>
      </DetailBody>
    </div>
  );
}
