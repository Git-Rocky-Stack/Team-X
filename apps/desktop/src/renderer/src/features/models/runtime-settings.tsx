import type { GpuBackend } from '@team-x/shared-types';
import { useState } from 'react';

import { GPU_BACKENDS } from './gpu-devices.js';
import { usePickFolder } from './pick-path.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import {
  useLocalRuntimeSettings,
  usePoolStatus,
  useSetLocalRuntimeSettings,
  useSetMaxConcurrent,
} from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';

const MIN_LOADED = 1;
const MAX_LOADED = 8;

function DownloadFolderField() {
  const settings = useLocalRuntimeSettings();
  const save = useSetLocalRuntimeSettings();
  const pick = usePickFolder('Select default model folder', (defaultLibraryFolder) =>
    save.mutate({ defaultLibraryFolder }),
  );

  return (
    <Field
      label="Download folder"
      htmlFor="models-default-folder"
      hint="Where Discover saves models. Without one it asks each time."
    >
      <div className="field flex h-10 items-stretch overflow-hidden text-body-sm">
        <span
          className="min-w-0 flex-1 self-center truncate px-3"
          data-testid="models-default-folder"
        >
          {settings.data?.defaultLibraryFolder ?? 'Not set'}
        </span>
        <button
          id="models-default-folder"
          type="button"
          aria-label="Choose folder"
          className="field-key"
          disabled={pick.isPending || save.isPending}
          onClick={() => pick.mutate()}
        >
          Choose
        </button>
      </div>
      <FormError error={pick.error ?? save.error} />
    </Field>
  );
}

function BackendField() {
  const settings = useLocalRuntimeSettings();
  const save = useSetLocalRuntimeSettings();
  const value = settings.data?.activeBackendIsAutoDetected
    ? 'auto'
    : (settings.data?.activeBackend ?? 'auto');

  return (
    <Field
      label="Backend"
      htmlFor="models-backend-select"
      hint="Automatic picks the fastest one this computer supports."
    >
      <NativeSelect
        id="models-backend-select"
        value={value}
        disabled={save.isPending}
        onChange={({ target }) =>
          save.mutate(
            target.value === 'auto'
              ? { activeBackendIsAutoDetected: true }
              : {
                  activeBackend: target.value as GpuBackend,
                  activeBackendIsAutoDetected: false,
                },
          )
        }
      >
        <option value="auto">Automatic</option>
        {GPU_BACKENDS.map((backend) => (
          <option key={backend.key} value={backend.key}>
            {backend.label}
          </option>
        ))}
        <option value="cpu">CPU</option>
      </NativeSelect>
      <FormError error={save.error} />
    </Field>
  );
}

function MaxLoadedField() {
  const pool = usePoolStatus();
  const save = useSetMaxConcurrent();
  // Null until touched, so the stored value can arrive late without replacing
  // a number that is being typed.
  const [draft, setDraft] = useState<string | null>(null);
  const saved = pool.data?.maxConcurrent;
  const text = draft ?? saved?.toString() ?? '';
  const count = /^\d+$/.test(text.trim()) ? Number(text) : Number.NaN;
  const isValid = count >= MIN_LOADED && count <= MAX_LOADED;
  // A server that would not stop can be told again, although the limit is stored already.
  const canApply = isValid && saved !== undefined && (count !== saved || save.isError);

  function apply() {
    // Back to mirroring the stored value once it is stored.
    save.mutate(count, { onSuccess: () => setDraft(null) });
  }

  return (
    <Field
      label="Max concurrent models"
      htmlFor="models-max-concurrent"
      hint={`${MIN_LOADED} to ${MAX_LOADED}. Each loaded model keeps its own share of video memory.`}
    >
      <form
        className="field flex h-10 items-stretch overflow-hidden text-body-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (canApply) apply();
        }}
      >
        <input
          id="models-max-concurrent"
          inputMode="numeric"
          autoComplete="off"
          aria-invalid={text !== '' && !isValid}
          value={text}
          onChange={(event) => setDraft(event.target.value)}
          className="min-w-0 flex-1 bg-transparent px-3 tabular-nums text-inherit outline-none"
        />
        <button
          type="submit"
          className="field-key disabled:opacity-50"
          disabled={!canApply || save.isPending}
        >
          Apply
        </button>
      </form>
      <FormError error={save.error} />
    </Field>
  );
}

export function RuntimeSettings() {
  const settings = useLocalRuntimeSettings();

  return (
    <Plate title="Settings">
      {settings.isError ? (
        <SubviewState
          state="error"
          title="The runtime settings could not be read"
          description={errorMessage(settings.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void settings.refetch()}>
              Retry
            </Button>
          }
        />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-3">
          <DownloadFolderField />
          <BackendField />
          <MaxLoadedField />
        </div>
      )}
    </Plate>
  );
}
