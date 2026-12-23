import type { LocalModel } from '@team-x/shared-types';

import { ModelBenchmarks } from './model-benchmarks.js';
import { ModelPrompts } from './model-prompts.js';
import { MODEL_STATUS, formatParams } from './model-row.js';
import { ModelTuning } from './model-tuning.js';

import {
  DetailBody,
  type DetailFact,
  DetailFacts,
  DetailHeader,
  Lamp,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useLocalModel } from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';
import { formatBytes } from '@/lib/format.js';

/** Where the model came from and what its file says. Rows that cannot apply are left out. */
function modelFacts(model: LocalModel): DetailFact[] {
  const facts: DetailFact[] = [];
  if (model.hfRepoId) facts.push({ label: 'Source', value: model.hfRepoId });
  facts.push({ label: 'License', value: model.license ?? 'Unknown' });
  if (model.sourcePath) facts.push({ label: 'File', value: model.sourcePath });
  facts.push(
    { label: 'Family', value: model.ggufArch ?? 'Unknown' },
    { label: 'Quantization', value: model.ggufQuant ?? 'Unknown' },
    { label: 'Parameters', value: formatParams(model.ggufParamsB) },
    { label: 'Size', value: formatBytes(model.ggufSizeBytes) },
    {
      label: 'Longest context',
      value:
        model.ggufContextMax === null
          ? 'Unknown'
          : `${model.ggufContextMax.toLocaleString()} tokens`,
    },
  );
  return facts;
}

interface ModelDetailProps {
  modelId: string | null;
  onClose: () => void;
}

export function ModelDetail({ modelId, onClose }: ModelDetailProps) {
  const query = useLocalModel(modelId);
  const model = query.data;
  const status = model ? MODEL_STATUS[model.status] : null;

  const { label, description } = query.isError
    ? { label: 'Could not load this model', description: errorMessage(query.error) }
    : model
      ? {
          label: model.displayName,
          description: 'Prompt overrides, tuning and benchmark history for this model.',
        }
      : { label: 'Loading model…', description: 'Loading this model’s details.' };

  return (
    <DetailSheet open={modelId !== null} onClose={onClose} label={label} description={description}>
      <div className="flex h-full flex-col">
        <DetailHeader
          title={model?.displayName ?? 'Model'}
          meta={status ? <Lamp label={status.label} tone={status.tone} /> : null}
          onClose={onClose}
        />
        <DetailBody className={model ? undefined : 'flex flex-col'}>
          {query.isError ? (
            <SubviewState
              state="error"
              title="This model could not be loaded"
              description={errorMessage(query.error)}
              action={
                <Button variant="outline" size="xs" onClick={() => void query.refetch()}>
                  Retry
                </Button>
              }
            />
          ) : model ? (
            <>
              <DetailFacts facts={modelFacts(model)} />
              <ModelPrompts model={model} />
              <ModelTuning modelId={model.id} />
              <ModelBenchmarks modelId={model.id} />
            </>
          ) : (
            <SubviewState state="loading" title="Loading model" />
          )}
        </DetailBody>
      </div>
    </DetailSheet>
  );
}
