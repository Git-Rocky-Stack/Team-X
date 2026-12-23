import { Glass, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useLocalModels, usePoolStatus, usePoolUnload } from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';

/** The models held in memory right now, each behind its own llama-server. */
export function LoadedModels() {
  const pool = usePoolStatus();
  const models = useLocalModels();
  const unload = usePoolUnload();

  function modelName(id: string): string {
    return models.data?.find((model) => model.id === id)?.displayName ?? id;
  }

  return (
    <Plate
      title="Loaded models"
      note={pool.data ? `${pool.data.loaded.length} of ${pool.data.maxConcurrent}` : undefined}
      bodyClassName="space-y-3"
      data-models-pool=""
    >
      {pool.isPending ? (
        <SubviewState state="loading" title="Reading what is loaded" />
      ) : pool.isError ? (
        <SubviewState
          state="error"
          title="The loaded models could not be read"
          description={errorMessage(pool.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void pool.refetch()}>
              Retry
            </Button>
          }
        />
      ) : pool.data.loaded.length === 0 ? (
        <SubviewState
          state="empty"
          title="No models are loaded"
          description="Load one from the Library tab."
        />
      ) : (
        <>
          <Glass className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col">Address</th>
                  <th scope="col" className="num">
                    Process
                  </th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pool.data.loaded.map((entry) => (
                  <tr key={entry.modelId}>
                    <td className="w-full max-w-0 truncate">{modelName(entry.modelId)}</td>
                    <td className="whitespace-nowrap text-muted-foreground">{entry.baseUrl}</td>
                    <td className="num text-muted-foreground">{entry.pid}</td>
                    <td className="num">
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={unload.isPending}
                        onClick={() => unload.mutate(entry.modelId)}
                      >
                        Unload
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Glass>
          <FormError error={unload.error} />
        </>
      )}
    </Plate>
  );
}
