import type { ProviderConfig, RuntimeProfile, RuntimeProfileKind } from '@team-x/shared-types';
import { useState } from 'react';

import { RUNTIME_KINDS } from './runtime-labels.js';
import {
  RUNTIME_FIELDS,
  type RuntimeProfileDraft,
  buildRuntimeConfig,
  draftFromProfile,
} from './runtime-profile-draft.js';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useCreateRuntimeProfile, useUpdateRuntimeProfile } from '@/hooks/use-runtime-profiles.js';

interface RuntimeProfileFormDialogProps {
  /** The runtime to change, or null to create one. Mount the dialog per edit: it reads this once. */
  profile: RuntimeProfile | null;
  companyId: string;
  providers: readonly ProviderConfig[];
  onClose: () => void;
}

export function RuntimeProfileFormDialog({
  profile,
  companyId,
  providers,
  onClose,
}: RuntimeProfileFormDialogProps) {
  const [draft, setDraft] = useState<RuntimeProfileDraft>(() => draftFromProfile(profile));
  const create = useCreateRuntimeProfile(companyId);
  const update = useUpdateRuntimeProfile(companyId);
  const patch = (change: Partial<RuntimeProfileDraft>) =>
    setDraft((current) => ({ ...current, ...change }));

  function submit() {
    const terms = {
      name: draft.name.trim(),
      kind: draft.kind,
      config: buildRuntimeConfig(draft, profile),
    };
    if (profile) update.mutate({ profileId: profile.id, ...terms }, { onSuccess: onClose });
    else create.mutate({ companyId, enabled: true, ...terms }, { onSuccess: onClose });
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={profile ? 'Edit runtime' : 'Create runtime'}
      description="Where an employee’s work runs."
      submitLabel={profile ? 'Save Runtime' : 'Create Runtime'}
      pendingLabel="Saving…"
      pending={create.isPending || update.isPending}
      canSubmit={draft.name.trim() !== ''}
      onSubmit={submit}
      error={create.error ?? update.error}
    >
      <Field label="Name" htmlFor="runtime-name">
        <Input
          id="runtime-name"
          value={draft.name}
          onChange={(event) => patch({ name: event.target.value })}
          placeholder="Local coding pool"
        />
      </Field>
      <Field
        label="Kind"
        htmlFor="runtime-kind"
        hint={RUNTIME_KINDS.find((entry) => entry.value === draft.kind)?.description}
      >
        <NativeSelect
          id="runtime-kind"
          value={draft.kind}
          onChange={(event) => patch({ kind: event.target.value as RuntimeProfileKind })}
        >
          {RUNTIME_KINDS.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {RUNTIME_FIELDS[draft.kind].map((field) => {
        const id = `runtime-${field.key}`;
        return (
          <Field key={field.key} label={field.label} htmlFor={id}>
            {field.key === 'providerId' ? (
              <NativeSelect
                id={id}
                value={draft.providerId}
                onChange={(event) => patch({ providerId: event.target.value })}
              >
                <option value="">{field.missing}</option>
                {providers.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input
                id={id}
                value={draft[field.key]}
                onChange={(event) => patch({ [field.key]: event.target.value })}
                placeholder={field.placeholder}
              />
            )}
          </Field>
        );
      })}
    </FormDialog>
  );
}
