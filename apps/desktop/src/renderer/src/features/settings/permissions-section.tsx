import { useMutation } from '@tanstack/react-query';
import type { AuthorityGrant, AuthorityPermission } from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import {
  EXTENSION_PRESETS,
  type ExtensionPreset,
  activePreset,
  presetChanges,
} from './extension-presets.js';
import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded, SettingsPlate } from './settings-plate.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { useEmployees } from '@/hooks/use-employees.js';
import {
  useAuthorityGrants,
  useCreateAuthorityGrant,
  useDeleteAuthorityGrant,
  useInstalledExtensions,
} from '@/hooks/use-extensions.js';
import { ipc } from '@/lib/ipc.js';
import { useAppStore } from '@/store/app-store.js';

const PRESET_OPTIONS = (Object.keys(EXTENSION_PRESETS) as ExtensionPreset[]).map((value) => ({
  value,
  label: EXTENSION_PRESETS[value].label,
}));

const PERMISSION: Record<AuthorityPermission, { label: string; tone: LampTone }> = {
  allow: { label: 'Allowed', tone: 'go' },
  prompt: { label: 'Asks first', tone: 'hold' },
  deny: { label: 'Denied', tone: 'fault' },
};

const RESOURCE_NAMES: Record<string, string> = {
  '*': 'Every capability',
  'filesystem.read': 'Read files',
  'filesystem.write': 'Write files',
  shell: 'Run shell commands',
  'vault.search': 'Search the vault',
  '{{documents}}': 'Documents',
  '{{desktop}}': 'Desktop',
  '{{downloads}}': 'Downloads',
};

export function PermissionsSection() {
  const companyId = useAppStore((state) => state.companyId);
  return companyId ? (
    <PermissionPlates companyId={companyId} />
  ) : (
    <Plate title="Extension permissions">
      <SubviewState state="empty" title="Select a workspace to set its permissions" />
    </Plate>
  );
}

function PermissionPlates({ companyId }: { companyId: string }) {
  const grantsQuery = useAuthorityGrants(companyId);
  const createGrant = useCreateAuthorityGrant();
  const deleteGrant = useDeleteAuthorityGrant(companyId);
  const applyPreset = useMutation({
    mutationFn: async (preset: ExtensionPreset) => {
      const { remove, add } = presetChanges(grantsQuery.data ?? [], preset);
      // Taken away first: stopping half way must never leave more allowed than either preset.
      for (const grantId of remove) await deleteGrant.mutateAsync(grantId);
      for (const grant of add) {
        await createGrant.mutateAsync({
          ...grant,
          companyId,
          scopeKind: 'company',
          scopeId: companyId,
          permission: 'allow',
        });
      }
      await grantsQuery.refetch();
    },
  });

  return (
    <>
      <SettingsPlate
        title="Extension permissions"
        query={grantsQuery}
        values={grantsQuery.data}
        saves={[applyPreset]}
      >
        {(grants) => {
          const preset = applyPreset.isPending ? applyPreset.variables : activePreset(grants);
          return (
            <RadioPads
              label="Extensions may"
              options={PRESET_OPTIONS}
              value={preset}
              onChange={(next) => applyPreset.mutate(next)}
              disabled={applyPreset.isPending}
              hint={
                preset
                  ? EXTENSION_PRESETS[preset].hint
                  : 'No preset matches the permissions below. Choosing one leaves those you added yourself.'
              }
            />
          );
        }}
      </SettingsPlate>
      <GrantsPlate companyId={companyId} />
    </>
  );
}

function GrantsPlate({ companyId }: { companyId: string }) {
  const grantsQuery = useAuthorityGrants(companyId);
  const deleteGrant = useDeleteAuthorityGrant(companyId);
  const { data: employees = [] } = useEmployees(companyId);
  const { data: extensions = [] } = useInstalledExtensions(companyId);

  function scopeName(grant: AuthorityGrant): string {
    if (grant.scopeKind === 'company') return 'the whole workspace';
    const named = grant.scopeKind === 'employee' ? employees : extensions;
    return (
      named.find((entry) => entry.id === grant.scopeId)?.name ??
      `Unknown ${grant.scopeKind} ${grant.scopeId.slice(0, 8)}`
    );
  }

  return (
    <Plate title="Permissions in force" bodyClassName="space-y-4">
      <AddFolderForm companyId={companyId} />
      <Loaded query={grantsQuery} what="permissions">
        {(grants) =>
          grants.length === 0 ? (
            <SubviewState
              state="empty"
              title="No permissions set"
              description="Employees have what their role gives them."
            />
          ) : (
            <SettingRows>
              {grants.map((grant) => (
                <SettingRow
                  key={grant.id}
                  label={RESOURCE_NAMES[grant.resourceId] ?? grant.resourceId}
                  hint={`${grant.resourceKind === 'path' ? 'Folder' : 'Capability'} for ${scopeName(grant)}`}
                  data-authority-grant={grant.id}
                >
                  <Lamp {...PERMISSION[grant.permission]} />
                  <ConfirmButton
                    label="Remove"
                    confirmLabel="Remove permission"
                    pendingLabel="Removing…"
                    pending={deleteGrant.isPending && deleteGrant.variables === grant.id}
                    onConfirm={() => deleteGrant.mutate(grant.id)}
                  />
                </SettingRow>
              ))}
            </SettingRows>
          )
        }
      </Loaded>
      <FormError error={deleteGrant.error} />
    </Plate>
  );
}

function AddFolderForm({ companyId }: { companyId: string }) {
  const [path, setPath] = useState('');
  const createGrant = useCreateAuthorityGrant();
  const chooseFolder = useMutation({
    mutationFn: () => ipc.system.selectDirectory({ title: 'Select a folder to allow' }),
    onSuccess: ({ canceled, folderPath }) => {
      if (!canceled && folderPath) setPath(folderPath);
    },
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!path.trim()) return;
    createGrant.mutate(
      {
        companyId,
        scopeKind: 'company',
        scopeId: companyId,
        resourceKind: 'path',
        resourceId: path.trim(),
        permission: 'allow',
      },
      { onSuccess: () => setPath('') },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-1">
      <Field label="Allow another folder" htmlFor="permission-folder">
        <div className="flex items-center gap-2">
          <Input
            id="permission-folder"
            value={path}
            onChange={(event) => setPath(event.target.value)}
            placeholder="C:\Projects"
            spellCheck={false}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => chooseFolder.mutate()}
            disabled={chooseFolder.isPending}
          >
            Browse
          </Button>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!path.trim() || createGrant.isPending}
          >
            {createGrant.isPending ? 'Adding…' : 'Allow'}
          </Button>
        </div>
      </Field>
      <FormError error={createGrant.error ?? chooseFolder.error} />
    </form>
  );
}
