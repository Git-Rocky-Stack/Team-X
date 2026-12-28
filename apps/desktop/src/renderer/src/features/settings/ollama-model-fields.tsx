import { type ProviderConfig, exceedsPrivacyTier, modelPrivacyTier } from '@team-x/shared-types';
import { useId } from 'react';

import { useDefaultModel } from './use-default-model.js';

import { Lamp } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useProviderModels } from '@/hooks/use-providers.js';
import { usePrivacySettings } from '@/hooks/use-settings.js';
import { PRIVACY_TIER_LABEL } from '@/lib/privacy-tiers.js';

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
 * must not be offered as a model it was found to have. Models that the privacy
 * tier refuses stay in the list, marked, so that nobody has to wonder where they are.
 */
export function OllamaModelFields({ provider }: { provider: ProviderConfig }) {
  const id = useId();
  const modelsQuery = useProviderModels(provider.id);
  const { typed, choose, pending, error } = useDefaultModel(provider);
  const listing = modelsQuery.data;
  const installed = listing?.status === 'ok' ? listing.models : [];
  const suggested = SUGGESTED_CLOUD_MODELS.filter((model) => !installed.includes(model));
  const maxTier = usePrivacySettings().data?.maxTier;
  const isBlocked = (model: string) => {
    const isRemote = listing?.remoteModels?.includes(model);
    const tier = isRemote ? 'open-source-cloud' : modelPrivacyTier(provider, model);
    return maxTier !== undefined && exceedsPrivacyTier(tier, maxTier);
  };
  const toOption = (model: string) => (
    <option key={model} value={model} disabled={isBlocked(model)}>
      {isBlocked(model) ? `${model} (blocked)` : model}
    </option>
  );
  const isDefaultBlocked = Boolean(provider.defaultModel && isBlocked(provider.defaultModel));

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
              onChange={(event) => choose(event.target.value)}
              disabled={pending}
            >
              <option value="" disabled>
                Choose
              </option>
              {installed.length > 0 ? (
                <optgroup label="On this server">{installed.map(toOption)}</optgroup>
              ) : null}
              <optgroup label="Ollama Cloud">{suggested.map(toOption)}</optgroup>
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
      {maxTier && (isDefaultBlocked || suggested.some(isBlocked)) ? (
        <div className="flex items-center justify-between gap-6">
          <p className="max-w-[72ch] text-body-sm">
            {isDefaultBlocked
              ? `${provider.defaultModel} counts as a cloud model, so ${PRIVACY_TIER_LABEL[maxTier]} blocks it. Employees without a model of their own will refuse to run.`
              : `Cloud models run on Ollama's servers, so ${PRIVACY_TIER_LABEL[maxTier]} blocks them.`}
          </p>
          <Lamp label="Blocked" tone={isDefaultBlocked ? 'fault' : 'off'} />
        </div>
      ) : null}
      <FormError error={error} />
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
