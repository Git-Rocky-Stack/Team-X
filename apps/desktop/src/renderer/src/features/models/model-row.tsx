import type { LocalModel, ModelStatus } from '@team-x/shared-types';

import { Lamp, type LampTone } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { usePoolLoad, usePoolUnload, useRemoveModel } from '@/hooks/use-local-gguf.js';
import { formatBytes } from '@/lib/format.js';

export const MODEL_STATUS: Record<ModelStatus, { label: string; tone: LampTone }> = {
  cold: { label: 'Not loaded', tone: 'off' },
  loading: { label: 'Loading', tone: 'live' },
  loaded: { label: 'Ready', tone: 'go' },
  error: { label: 'Failed', tone: 'fault' },
  unreachable: { label: 'Unreachable', tone: 'fault' },
  missing: { label: 'Not found', tone: 'fault' },
};

/** `137M`, `8.0B`, `70B`: how model names quote their size. */
export function formatParams(billions: number | null): string {
  if (billions === null) return 'Unknown';
  if (billions < 1) return `${Math.round(billions * 1_000)}M`;
  return `${billions.toFixed(billions < 10 ? 1 : 0)}B`;
}

/** Family, quantization, parameters and abilities, as far as the file told us. */
export function describeModel(model: LocalModel): string {
  return [
    model.ggufArch,
    model.ggufQuant,
    model.ggufParamsB !== null && `${formatParams(model.ggufParamsB)} parameters`,
    model.isToolCapable && 'calls tools',
    model.isEmbeddingModel && 'makes embeddings',
  ]
    .filter(Boolean)
    .join(', ');
}

interface ModelRowProps {
  model: LocalModel;
  isLoaded: boolean;
  onOpen: () => void;
}

export function ModelRow({ model, isLoaded, onOpen }: ModelRowProps) {
  const load = usePoolLoad();
  const unload = usePoolUnload();
  const remove = useRemoveModel();
  const status = MODEL_STATUS[model.status];
  const facts = describeModel(model);

  return (
    <tr data-model-row={model.id}>
      <td className="w-full max-w-0">
        <button
          type="button"
          onClick={onOpen}
          className="block max-w-full truncate rounded-inset text-left hover:text-lit"
        >
          {model.displayName}
        </button>
        {facts ? <span className="block text-caption text-muted-foreground">{facts}</span> : null}
        {model.statusDetail ? (
          <span className="block text-caption text-hold">{model.statusDetail}</span>
        ) : null}
        <FormError error={load.error ?? unload.error ?? remove.error} />
      </td>
      <td className="num hidden whitespace-nowrap xl:table-cell">
        {formatBytes(model.ggufSizeBytes)}
      </td>
      <td>
        <Lamp label={status.label} tone={status.tone} />
      </td>
      <td>
        <div className="flex justify-end gap-1">
          {isLoaded ? (
            <Button
              variant="outline"
              size="xs"
              disabled={unload.isPending}
              onClick={() => unload.mutate(model.id)}
            >
              {unload.isPending ? 'Unloading…' : 'Unload'}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="xs"
              disabled={load.isPending || model.status === 'loading' || model.status === 'missing'}
              onClick={() => load.mutate(model.id)}
            >
              {load.isPending ? 'Loading…' : 'Load'}
            </Button>
          )}
          <ConfirmButton
            label="Remove"
            confirmLabel="Remove model"
            pendingLabel="Removing…"
            pending={remove.isPending}
            onConfirm={() => remove.mutate(model.id)}
          />
        </div>
      </td>
    </tr>
  );
}
