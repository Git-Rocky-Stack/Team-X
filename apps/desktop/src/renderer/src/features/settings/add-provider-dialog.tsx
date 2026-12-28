import {
  PRIVACY_TIER_PROVIDER_LABEL,
  type PrivacyTier,
  type ProviderKind,
  canBeLocal,
} from '@team-x/shared-types';
import { useState } from 'react';

import { PROVIDER_KINDS } from './provider-kinds.js';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useAddProvider } from '@/hooks/use-providers.js';

const TIERS = Object.entries(PRIVACY_TIER_PROVIDER_LABEL) as [PrivacyTier, string][];

const EMPTY_FORM = {
  kind: 'anthropic' as ProviderKind,
  name: 'Anthropic',
  privacyTier: 'proprietary-cloud' as PrivacyTier,
  apiKey: '',
  baseUrl: '',
  defaultModel: '',
};

interface AddProviderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddProviderDialog({ open, onOpenChange }: AddProviderDialogProps) {
  const addProvider = useAddProvider();
  const [form, setForm] = useState(EMPTY_FORM);
  const kind = PROVIDER_KINDS.find((entry) => entry.value === form.kind);
  const tiers = TIERS.filter(([value]) => value !== 'local' || canBeLocal(form.kind));
  const baseUrl = kind?.needsBaseUrl ? form.baseUrl.trim() : '';
  const defaultModel = kind?.needsBaseUrl ? form.defaultModel.trim() : '';
  const canSubmit =
    form.name.trim().length > 0 && (!kind?.needsBaseUrl || (baseUrl && defaultModel) !== '');

  function handleOpenChange(next: boolean) {
    if (!next) {
      setForm(EMPTY_FORM);
      addProvider.reset();
    }
    onOpenChange(next);
  }

  /** The name follows the type until the operator types one of their own. */
  function handleKindChange(value: ProviderKind) {
    const next = PROVIDER_KINDS.find((entry) => entry.value === value);
    if (!next) return;
    setForm((current) => ({
      ...current,
      kind: value,
      privacyTier: next.defaultTier,
      name:
        !current.name.trim() || PROVIDER_KINDS.some((entry) => entry.label === current.name)
          ? next.label
          : current.name,
    }));
  }

  function handleSubmit() {
    addProvider.mutate(
      {
        name: form.name.trim(),
        kind: form.kind,
        privacyTier: form.privacyTier,
        apiKey: (kind?.needsKey && form.apiKey.trim()) || undefined,
        configJson: baseUrl ? JSON.stringify({ baseUrl, defaultModel }) : undefined,
      },
      { onSuccess: () => handleOpenChange(false) },
    );
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Add provider"
      description="Connects a model service that employees can run on."
      submitLabel="Add provider"
      pendingLabel="Adding…"
      pending={addProvider.isPending}
      canSubmit={canSubmit}
      onSubmit={handleSubmit}
      error={addProvider.error}
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Type" htmlFor="provider-kind">
          <NativeSelect
            id="provider-kind"
            value={form.kind}
            onChange={(event) => handleKindChange(event.target.value as ProviderKind)}
          >
            {PROVIDER_KINDS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Name" htmlFor="provider-name">
          <Input
            id="provider-name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </Field>
      </div>

      {kind?.needsBaseUrl ? (
        <>
          <Field
            label="Server address"
            htmlFor="provider-url"
            hint="The address ending in the API version."
          >
            <Input
              id="provider-url"
              value={form.baseUrl}
              onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
              placeholder="https://models.example.com/v1"
              spellCheck={false}
            />
          </Field>
          <Field
            label="Default model"
            htmlFor="provider-model"
            hint="Runs when an employee names no model."
          >
            <Input
              id="provider-model"
              value={form.defaultModel}
              onChange={(event) => setForm({ ...form, defaultModel: event.target.value })}
              placeholder="The name this server gives it"
              spellCheck={false}
            />
          </Field>
        </>
      ) : null}

      {kind?.needsKey ? (
        <Field
          label="API key"
          htmlFor="provider-key"
          hint="Kept in your system keychain, never in the database. You can add it later."
        >
          <Input
            id="provider-key"
            type="password"
            autoComplete="off"
            value={form.apiKey}
            onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
            placeholder="Paste a key"
          />
        </Field>
      ) : null}

      <Field
        label="Privacy tier"
        htmlFor="provider-tier"
        hint="The Privacy tab decides which tiers may run."
      >
        <NativeSelect
          id="provider-tier"
          value={form.privacyTier}
          onChange={(event) => setForm({ ...form, privacyTier: event.target.value as PrivacyTier })}
        >
          {tiers.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </FormDialog>
  );
}
