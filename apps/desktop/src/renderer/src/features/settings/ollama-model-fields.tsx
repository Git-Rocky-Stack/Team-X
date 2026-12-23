import type { ProviderConfig } from '@team-x/shared-types';
import { useId } from 'react';

import { useSettingsDraft } from './use-settings-draft.js';
import { useTypedValue } from './use-typed-value.js';

import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useProviderModels, useUpdateProvider } from '@/hooks/use-providers.js';

/** Hosted Ollama models worth offering even when the server does not list them. */
const SUGGESTED_CLOUD_MODELS = [
  'gpt-oss:120b-cloud',
  'gpt-oss:20b-cloud',
  'deepseek-v3.1:671b-cloud',
  'qwen3-coder:480b-cloud',
  'glm-5.1:cloud',
  'minimax-m2.7:cloud',
  'kimi-k2.5:cloud',
  'gemma4:31b-cloud',
  'qwen3.5:397b-cloud',
];

/**
 * Which model runs when an employee names none. `status` matters: a server
 * that refuses the request still answers with the configured default, and that
 * must not be offered as a model it was found to have.
 */
export function OllamaModelFields({ provider }: { provider: ProviderConfig }) {
  const id = useId();
  const modelsQuery = useProviderModels(provider.id);
  const updateProvider = useUpdateProvider();
  const listing = modelsQuery.data;
  const installed = listing?.status === 'ok' ? listing.models : [];
  const suggested = SUGGESTED_CLOUD_MODELS.filter((model) => !installed.includes(model));

  const { values = provider, set } = useSettingsDraft(provider, ({ defaultModel }) =>
    updateProvider.mutateAsync({
      providerId: provider.id,
      configJson: JSON.stringify({
        ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
        ...(defaultModel ? { defaultModel } : {}),
      }),
    }),
  );
  const typed = useTypedValue({
    saved: values.defaultModel ?? '',
    format: String,
    parse: (text) => text.trim(),
    onSave: (model) => set('defaultModel', model),
  });

  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Default model" htmlFor={id} hint="Any valid model name.">
          <Input id={id} placeholder="llama3.1:8b" spellCheck={false} {...typed} />
        </Field>
        <Field
          label="Choose a model"
          htmlFor={`${id}-list`}
          hint={modelListHint(modelsQuery.isError, listing, installed.length)}
        >
          <div className="flex items-center gap-2">
            <NativeSelect
              id={`${id}-list`}
              value=""
              onChange={(event) => set('defaultModel', event.target.value)}
              disabled={updateProvider.isPending}
            >
              <option value="" disabled>
                Choose
              </option>
              {installed.length > 0 ? (
                <optgroup label="On this server">
                  {installed.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="Ollama Cloud">
                {suggested.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </optgroup>
            </NativeSelect>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void modelsQuery.refetch()}
              disabled={modelsQuery.isFetching}
            >
              {modelsQuery.isFetching ? 'Reading…' : 'Refresh'}
            </Button>
          </div>
        </Field>
      </div>
      <FormError error={updateProvider.error} />
    </div>
  );
}

function modelListHint(
  failed: boolean,
  listing: { status: string; detail?: string } | undefined,
  installedCount: number,
): string {
  if (listing?.status === 'error') {
    return `The Ollama server refused the request${listing.detail ? ` (${listing.detail})` : ''}. Check its address and credentials.`;
  }
  if (failed || (listing && listing.status !== 'ok')) {
    return 'The Ollama server could not be reached, so only cloud models are listed.';
  }
  if (!listing) return 'Reading the models on this server.';
  return installedCount === 0
    ? 'This server has no models yet.'
    : `${installedCount.toLocaleString()} on this server.`;
}
