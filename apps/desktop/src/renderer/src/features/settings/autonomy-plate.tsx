import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ExtensionsAutonomyMode, SettingsGetExtensionsResponse } from '@team-x/shared-types';

import { SettingRow, SettingRows, SwitchSetting } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { useProactiveSettings, useProactiveState, useScanForWork } from '@/hooks/use-proactive.js';
import { useExtensionsSettings, useSetExtensionsSettings } from '@/hooks/use-settings.js';
import { plural } from '@/lib/format.js';
import { ipc } from '@/lib/ipc.js';

const MODES: { value: ExtensionsAutonomyMode; label: string; hint: string }[] = [
  {
    value: 'conservative',
    label: 'Conservative',
    hint: 'New extensions stay off until you approve them.',
  },
  {
    value: 'balanced',
    label: 'Balanced',
    hint: 'Skills without sensitive permissions switch on by themselves. MCP servers and all other skills wait for you.',
  },
  {
    value: 'autonomous',
    label: 'Autonomous',
    hint: 'Extensions switch on at once. What they may do is still limited by the level and by roles.',
  },
];

/** The master switch covers every workspace; each one opts in on its dashboard. */
function useSetProactiveMaster() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => ipc.settings.setProactive({ enabled }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings', 'proactive'] }),
        queryClient.invalidateQueries({ queryKey: ['proactive', 'state'] }),
        // A scan that was waiting for its turn does not start any more.
        queryClient.invalidateQueries({ queryKey: ['chat-waiting'] }),
      ]),
  });
}

export function AutonomyPlate({ companyId }: { companyId: string | null }) {
  const extensionsQuery = useExtensionsSettings();
  const saveMode = useSetExtensionsSettings();
  const proactiveQuery = useProactiveSettings();
  const saveMaster = useSetProactiveMaster();
  const extensions = useSettingsDraft<SettingsGetExtensionsResponse>(
    extensionsQuery.data,
    ({ autonomyMode = 'conservative' }) => saveMode.mutateAsync({ autonomyMode }),
  );
  const proactive = useSettingsDraft(proactiveQuery.data, ({ enabled = false }) =>
    saveMaster.mutateAsync(enabled),
  );

  return (
    <SettingsPlate
      title="Autonomy"
      query={extensionsQuery.isError ? extensionsQuery : proactiveQuery}
      values={
        extensions.values && proactive.values
          ? { mode: extensions.values.autonomyMode, proactive: proactive.values.enabled }
          : undefined
      }
      saves={[saveMode, saveMaster]}
    >
      {(values) => (
        <>
          <RadioPads
            label="New extensions"
            options={MODES}
            value={values.mode}
            onChange={(next) => extensions.set('autonomyMode', next)}
            hint={MODES.find((mode) => mode.value === values.mode)?.hint}
          />
          <SettingRows>
            <SwitchSetting
              id="proactive-master"
              label="Proactive master switch"
              hint="Lets employees start work unasked. Each workspace also has its own switch on its dashboard."
              value={values.proactive}
              onSave={(next) => proactive.set('enabled', next)}
            />
            {values.proactive && companyId ? (
              <WorkspaceWorkRow key={companyId} companyId={companyId} />
            ) : null}
          </SettingRows>
        </>
      )}
    </SettingsPlate>
  );
}

function WorkspaceWorkRow({ companyId }: { companyId: string }) {
  const { data, isError } = useProactiveState(companyId);
  const scan = useScanForWork(companyId);

  function status(): string {
    if (isError) return 'Its status could not be read.';
    if (!data) return 'Reading its status.';
    if (!data.enabled) return 'Proactive work is off here. Switch it on from the dashboard.';
    if (scan.data) return `The last scan queued ${plural(scan.data.queuedCount, 'task')}.`;
    return `${plural(data.activeWork, 'task')} running, ${data.queuedWork.toLocaleString()} queued.`;
  }

  return (
    <SettingRow
      label="This workspace"
      hint={
        <>
          {status()}
          <FormError error={scan.error} />
        </>
      }
    >
      <Button
        size="xs"
        variant="outline"
        onClick={() => scan.mutate()}
        disabled={!data?.enabled || scan.isPending}
      >
        {scan.isPending ? 'Scanning…' : 'Scan for work'}
      </Button>
    </SettingRow>
  );
}
