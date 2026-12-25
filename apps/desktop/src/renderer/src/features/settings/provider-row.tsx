import { PRIVACY_TIER_PROVIDER_LABEL, type ProviderConfig } from '@team-x/shared-types';
import { type FormEvent, useId, useState } from 'react';

import { OllamaModelFields } from './ollama-model-fields.js';
import { providerKind } from './provider-kinds.js';
import { useDefaultModel } from './use-default-model.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { Lamp } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { Switch } from '@/components/ui/switch.js';
import {
  useRemoveProvider,
  useTestProviderConnection,
  useUpdateProvider,
} from '@/hooks/use-providers.js';

/** One provider: its switch, and behind Configure its key or model, a check, and removal. */
export function ProviderRow({ provider }: { provider: ProviderConfig }) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const toggleProvider = useUpdateProvider();
  const removeProvider = useRemoveProvider();
  const kind = providerKind(provider.kind);
  const { values = provider, set } = useSettingsDraft(provider, ({ enabled }) =>
    toggleProvider.mutateAsync({ providerId: provider.id, enabled }),
  );
  const facts = [
    PRIVACY_TIER_PROVIDER_LABEL[provider.privacyTier] ?? provider.privacyTier,
    provider.name === kind.label ? null : kind.label,
    provider.defaultModel,
    provider.baseUrl,
  ].filter(Boolean);

  return (
    <li className="space-y-3 py-3 first:pt-0 last:pb-0" data-provider-row={provider.id}>
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <p className="truncate text-body-strong">{provider.name}</p>
          <p className="truncate text-caption text-muted-foreground">{facts.join(', ')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="xs"
            variant="outline"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={`Configure ${provider.name}`}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Close' : 'Configure'}
          </Button>
          <Switch
            checked={values.enabled}
            aria-label={`Enable ${provider.name}`}
            onCheckedChange={(enabled) => set('enabled', enabled)}
          />
        </div>
      </div>
      <FormError error={toggleProvider.error ?? removeProvider.error} />

      {open ? (
        <div id={panelId} className="tray space-y-4 p-4">
          {provider.kind === 'ollama' ? <OllamaModelFields provider={provider} /> : null}
          {kind.needsBaseUrl ? <DefaultModelField provider={provider} /> : null}
          {kind.needsKey ? <ApiKeyForm provider={provider} /> : null}
          <div className="flex items-center justify-between gap-6">
            <ProviderCheck provider={provider} />
            <ConfirmButton
              label="Remove"
              confirmLabel="Remove provider"
              pendingLabel="Removing…"
              pending={removeProvider.isPending}
              onConfirm={() => removeProvider.mutate(provider.id)}
            />
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** For a server whose models this app cannot know. */
function DefaultModelField({ provider }: { provider: ProviderConfig }) {
  const id = useId();
  const { typed, error } = useDefaultModel(provider);
  return (
    <div className="space-y-1">
      <Field label="Default model" htmlFor={id} hint="Runs when an employee names no model.">
        <Input id={id} placeholder="The name this server gives it" spellCheck={false} {...typed} />
      </Field>
      <FormError error={error} />
    </div>
  );
}

function ApiKeyForm({ provider }: { provider: ProviderConfig }) {
  const id = useId();
  const saveKey = useUpdateProvider();
  const [apiKey, setApiKey] = useState('');

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const key = apiKey.trim();
    if (!key) return;
    saveKey.mutate({ providerId: provider.id, apiKey: key }, { onSuccess: () => setApiKey('') });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-1">
      <Field
        label="API key"
        htmlFor={id}
        hint={
          saveKey.isSuccess
            ? 'Saved in your system keychain.'
            : 'Kept in your system keychain. Saving a new key replaces the old one.'
        }
      >
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="Paste a key"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!apiKey.trim() || saveKey.isPending}
          >
            {saveKey.isPending ? 'Saving…' : 'Save key'}
          </Button>
        </div>
      </Field>
      <FormError error={saveKey.error} />
    </form>
  );
}

/**
 * Ollama is asked for its model list. Every other kind is asked for one word,
 * because only an answer proves that the key, the credit and the model work.
 */
function ProviderCheck({ provider }: { provider: ProviderConfig }) {
  const check = useTestProviderConnection();
  const passed = check.data?.ok === true;
  const failure = check.error ?? (check.data && !passed ? (check.data.error ?? 'Failed') : null);

  return (
    <div className="flex min-w-0 items-center gap-3">
      <Button
        size="xs"
        variant="outline"
        onClick={() => check.mutate(provider.id)}
        disabled={check.isPending}
      >
        {check.isPending ? 'Testing…' : 'Test connection'}
      </Button>
      {passed ? (
        <>
          <Lamp label="Connected" tone="go" />
          <span className="truncate text-caption text-muted-foreground">{check.data?.detail}</span>
        </>
      ) : null}
      {failure ? (
        <>
          <Lamp label="Failed" tone="fault" />
          <FormError error={failure} />
        </>
      ) : null}
    </div>
  );
}
