import type { BenchmarkResult } from '@team-x/shared-types';

import { DetailSection, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useBenchmarkHistory, useRunBenchmark } from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';
import { formatDate, formatDuration } from '@/lib/format.js';

function BenchmarkTable({ runs }: { runs: readonly BenchmarkResult[] }) {
  return (
    <div className="glass overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Ran</th>
            <th scope="col">On</th>
            <th scope="col" className="num">
              Reads
            </th>
            <th scope="col" className="num">
              Writes
            </th>
            <th scope="col" className="num">
              First word
            </th>
            <th scope="col" className="num">
              Peak VRAM
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td className="whitespace-nowrap">{formatDate(run.ranAt)}</td>
              <td>{run.backend.toUpperCase()}</td>
              <td className="num">{run.promptEvalTokS.toFixed(1)}</td>
              <td className="num">{run.genTokS.toFixed(1)}</td>
              <td className="num whitespace-nowrap">{formatDuration(run.ttftMs)}</td>
              <td className="num whitespace-nowrap">
                {run.vramPeakMb === null ? 'Not measured' : `${run.vramPeakMb.toLocaleString()} MB`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ModelBenchmarks({ modelId }: { modelId: string }) {
  const history = useBenchmarkHistory(modelId);
  const run = useRunBenchmark();

  return (
    <DetailSection title="Benchmarks">
      <div className="flex items-center justify-between gap-6">
        <p className="text-body-sm text-muted-foreground">
          A run loads the model, takes one of its places in memory, and writes a fixed answer.
          Speeds are tokens per second.
        </p>
        <Button size="xs" disabled={run.isPending} onClick={() => run.mutate(modelId)}>
          {run.isPending ? 'Running…' : 'Run benchmark'}
        </Button>
      </div>
      <FormError error={run.error} />
      {history.isPending ? (
        <SubviewState state="loading" title="Reading benchmark history" />
      ) : history.isError ? (
        <SubviewState
          state="error"
          title="Benchmark history could not be read"
          description={errorMessage(history.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void history.refetch()}>
              Retry
            </Button>
          }
        />
      ) : history.data.length === 0 ? (
        <SubviewState state="empty" title="This model has never been benchmarked" />
      ) : (
        <BenchmarkTable runs={history.data} />
      )}
    </DetailSection>
  );
}
