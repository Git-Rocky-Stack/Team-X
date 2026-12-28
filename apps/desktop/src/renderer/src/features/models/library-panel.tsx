import { useState } from 'react';

import { ModelDetail } from './model-detail.js';
import { ModelRow } from './model-row.js';
import { usePickFolder, usePickModelFile } from './pick-path.js';
import { WatchedFolders } from './watched-folders.js';

import { Glass, Plate, SubviewState, ViewHeader } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useAddModelFile,
  useAddModelFolder,
  useLocalModels,
  usePoolStatus,
} from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';

export function LibraryPanel() {
  const models = useLocalModels({ watch: true });
  const pool = usePoolStatus();
  const addFile = useAddModelFile();
  const addFolder = useAddModelFolder();
  const pickFile = usePickModelFile('Select a GGUF model file', (path) => addFile.mutate(path));
  const pickFolder = usePickFolder('Select model folder', (path) =>
    addFolder.mutate({ path, recursive: true }),
  );
  const [openModelId, setOpenModelId] = useState<string | null>(null);

  const loadedIds = new Set(pool.data?.loaded.map((entry) => entry.modelId));

  return (
    <div className="rack" data-models-panel="library">
      <ViewHeader
        title="Local models"
        description="GGUF models this computer can run, from single files and watched folders."
        actions={
          <>
            <Button
              variant="outline"
              size="xs"
              disabled={models.isPending}
              onClick={() => void models.refetch()}
            >
              Refresh
            </Button>
            <Button
              variant="outline"
              size="xs"
              disabled={pickFolder.isPending || addFolder.isPending}
              onClick={() => pickFolder.mutate()}
            >
              {addFolder.isPending ? 'Adding…' : 'Add Folder'}
            </Button>
            <Button
              size="xs"
              disabled={pickFile.isPending || addFile.isPending}
              onClick={() => pickFile.mutate()}
            >
              {addFile.isPending ? 'Adding…' : 'Add File'}
            </Button>
          </>
        }
      />

      <Plate bodyClassName="space-y-3">
        <FormError error={pickFile.error ?? addFile.error ?? pickFolder.error ?? addFolder.error} />
        {models.isPending ? (
          <SubviewState state="loading" title="Reading the library" />
        ) : models.isError ? (
          <SubviewState
            state="error"
            title="The model library could not be read"
            description={errorMessage(models.error)}
            action={
              <Button variant="outline" size="xs" onClick={() => void models.refetch()}>
                Retry
              </Button>
            }
          />
        ) : models.data.length === 0 ? (
          <SubviewState
            state="empty"
            title="No models in the library"
            description="Add a file, watch a folder or try Discover."
          />
        ) : (
          <Glass className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col" className="num hidden xl:table-cell">
                    Size
                  </th>
                  <th scope="col">State</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {models.data.map((model) => (
                  <ModelRow
                    key={model.id}
                    model={model}
                    isLoaded={loadedIds.has(model.id)}
                    onOpen={() => setOpenModelId(model.id)}
                  />
                ))}
              </tbody>
            </table>
          </Glass>
        )}
      </Plate>

      <WatchedFolders />

      {/* Keyed so unsaved drafts die with their drawer. Without it, a prompt typed
          for one model would still be in the field, ready to save, on the next. */}
      <ModelDetail
        key={openModelId ?? 'none'}
        modelId={openModelId}
        onClose={() => setOpenModelId(null)}
      />
    </div>
  );
}
