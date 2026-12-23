import type { AutonomyBenchmarkScenarioId, RuntimeProfileKind } from '@team-x/shared-types';
import { AUTONOMY_BENCHMARK_SCENARIO_IDS, RUNTIME_PROFILE_KINDS } from '@team-x/shared-types';
import { type ReactNode, useState } from 'react';

import { SCENARIO_LABELS } from './benchmark-labels.js';
import { BenchmarkResults } from './benchmark-results.js';
import { runtimeKindLabel } from './runtime-labels.js';

import { Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useAutonomyBenchmark } from '@/hooks/use-autonomy-benchmark.js';

function toggled<T>(values: ReadonlySet<T>, value: T): ReadonlySet<T> {
  const next = new Set(values);
  if (!next.delete(value)) next.add(value);
  return next;
}

function ChoiceGroup({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-silk text-muted-foreground">{legend}</legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(208px,1fr))] gap-x-6 gap-y-2">
        {children}
      </div>
    </fieldset>
  );
}

function Choice({
  label,
  checked,
  onToggle,
  ...props
}: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-body-sm" {...props}>
      <input type="checkbox" checked={checked} onChange={onToggle} />
      {label}
    </label>
  );
}

export function AutonomyBenchmarkPanel({ companyId }: { companyId: string }) {
  const benchmark = useAutonomyBenchmark(companyId);
  const [kinds, setKinds] = useState<ReadonlySet<RuntimeProfileKind>>(
    () => new Set(RUNTIME_PROFILE_KINDS),
  );
  const [scenarios, setScenarios] = useState<ReadonlySet<AutonomyBenchmarkScenarioId>>(
    () => new Set(AUTONOMY_BENCHMARK_SCENARIO_IDS),
  );

  return (
    <div className="rack" data-autonomy-benchmark-panel="">
      <Plate
        title="Set up"
        note="Simulated, so nothing is charged"
        action={
          <>
            {benchmark.report ? (
              <Button
                size="xs"
                variant="outline"
                disabled={benchmark.isRunning}
                onClick={benchmark.reset}
              >
                Clear
              </Button>
            ) : null}
            <Button
              size="xs"
              disabled={kinds.size === 0 || scenarios.size === 0 || benchmark.isRunning}
              onClick={() =>
                benchmark.run({
                  // In table order, whatever order they were ticked in.
                  runtimeKinds: RUNTIME_PROFILE_KINDS.filter((kind) => kinds.has(kind)),
                  scenarioIds: AUTONOMY_BENCHMARK_SCENARIO_IDS.filter((id) => scenarios.has(id)),
                })
              }
            >
              {benchmark.isRunning ? 'Running…' : 'Run Benchmark'}
            </Button>
          </>
        }
        bodyClassName="space-y-6"
      >
        <ChoiceGroup legend="Runtimes">
          {RUNTIME_PROFILE_KINDS.map((kind) => (
            <Choice
              key={kind}
              label={runtimeKindLabel(kind)}
              checked={kinds.has(kind)}
              onToggle={() => setKinds((current) => toggled(current, kind))}
              data-autonomy-benchmark-runtime={kind}
            />
          ))}
        </ChoiceGroup>
        <ChoiceGroup legend="Scenarios">
          {AUTONOMY_BENCHMARK_SCENARIO_IDS.map((scenarioId) => (
            <Choice
              key={scenarioId}
              label={SCENARIO_LABELS[scenarioId]}
              checked={scenarios.has(scenarioId)}
              onToggle={() => setScenarios((current) => toggled(current, scenarioId))}
              data-autonomy-benchmark-scenario={scenarioId}
            />
          ))}
        </ChoiceGroup>
        <FormError error={benchmark.error} />
      </Plate>
      {benchmark.report ? <BenchmarkResults report={benchmark.report} /> : null}
    </div>
  );
}
