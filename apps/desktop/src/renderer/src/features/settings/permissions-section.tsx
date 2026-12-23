import { useMutation } from '@tanstack/react-query';
import {
  type AuthorityGrant,
  type AuthorityPermission,
  CEO_SHELL_CAPABILITY,
} from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import {
  EXTENSION_PRESETS,
  type ExtensionPreset,
  activePreset,
  ceoShellChanges,
  isCeoShellOn,
  presetChanges,
  webPageChanges,
  webPageGrants,
} from './extension-presets.js';
import { SettingRow, SettingRows, SwitchSetting } from './setting-row.js';
import { Loaded, SettingsPlate } from './settings-plate.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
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
  [CEO_SHELL_CAPABILITY]: 'Run shell commands as CEO',
  network: 'Open web pages',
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

  async function apply({ remove, add }: ReturnType<typeof presetChanges>) {
    // Taken away first: stopping half way must never leave more allowed than before or after.
    for (const grantId of remove) await deleteGrant.mutateAsync(grantId);
    for (const grant of add) {
      await createGrant.mutateAsync({
        ...grant,
        companyId,
        scopeKind: 'company',
        scopeId: companyId,
      });
    }
    await grantsQuery.refetch();
  }

  const applyPreset = useMutation({
    mutationFn: (preset: ExtensionPreset) => apply(presetChanges(grantsQuery.data ?? [], preset)),
  });
  const allowWebPages = useMutation({
    mutationFn: (allow: boolean) => apply(webPageChanges(grantsQuery.data ?? [], allow)),
  });
  const giveCeoShell = useMutation({
    mutationFn: (isOn: boolean) => apply(ceoShellChanges(grantsQuery.data ?? [], isOn)),
  });
  const isSaving = applyPreset.isPending || allowWebPages.isPending || giveCeoShell.isPending;

  return (
    <>
      <SettingsPlate
        title="Extension permissions"
        query={grantsQuery}
        values={grantsQuery.data}
        saves={[applyPreset, allowWebPages, giveCeoShell]}
      >
        {(grants) => {
          const preset = applyPreset.isPending ? applyPreset.variables : activePreset(grants);
          return (
            <>
              <RadioPads
                label="Extensions may"
                options={PRESET_OPTIONS}
                value={preset}
                onChange={(next) => applyPreset.mutate(next)}
                disabled={isSaving}
                hint={
                  preset
                    ? EXTENSION_PRESETS[preset].hint
                    : 'No preset matches the permissions below. Choosing one leaves those you added yourself.'
                }
              />
              {preset === 'safe' || preset === 'standard' ? (
                <SwitchSetting
                  id="permission-web-pages"
                  label="Open web pages"
                  hint={`${EXTENSION_PRESETS[preset].label} does not include this. Pages on this computer and your network stay closed.`}
                  value={
                    allowWebPages.isPending
                      ? allowWebPages.variables
                      : webPageGrants(grants).length > 0
                  }
                  disabled={isSaving}
                  onSave={(next) => allowWebPages.mutate(next)}
                />
              ) : null}
              <SwitchSetting
                id="permission-ceo-shell"
                label="CEO may run shell commands"
                hint={
                  preset === 'safe'
                    ? 'Safe keeps the shell from everyone. This counts once you choose a wider preset.'
                    : 'Off keeps the shell and git from the CEO, whatever else is allowed. Nobody else is affected.'
                }
                value={giveCeoShell.isPending ? giveCeoShell.variables : isCeoShellOn(grants)}
                disabled={isSaving}
                onSave={(next) => giveCeoShell.mutate(next)}
              />
            </>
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
  const { data: employees = [] } = useEveryEmployee(companyId);
  const { data: extensions = [] } = useInstalledExtensions(companyId);

  function scopeName(grant: AuthorityGrant): string {
    if (grant.scopeKind === 'company') return 'the whole workspace';
    const isEmployee = grant.scopeKind === 'employee';
    const named = isEmployee ? employees : extensions;
    return (
      named.find((entry) => entry.id === grant.scopeId)?.name ??
      (isEmployee ? 'a former employee' : 'a removed extension')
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
      <Field
        label="Allow another folder"
        htmlFor="permission-folder"
        hint="Every employee also has a private work folder of their own, which is always open to them."
      >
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
