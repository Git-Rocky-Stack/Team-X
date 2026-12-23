import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type Company, OPERATOR_AUTH_MODES, type OperatorAuthMode } from '@team-x/shared-types';

import { AUTH_MODE_LABELS, READINESS_STATES } from '../autonomy/access-labels.js';

import { SettingRow, SettingRows } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';

import { Lamp } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { useOperatorInvites, useSharingReadiness } from '@/hooks/use-operators.js';
import { formatDateTime, plural } from '@/lib/format.js';
import { ipc } from '@/lib/ipc.js';
import { useAppStore } from '@/store/app-store.js';

const MODE_OPTIONS = OPERATOR_AUTH_MODES.map((value) => ({
  value,
  label: AUTH_MODE_LABELS[value],
}));

const MODE_HINTS: Record<OperatorAuthMode, string> = {
  local: 'One person, on this machine, without signing in.',
  invited: 'People you invite may supervise this workspace.',
  cloud: 'Meant for a hosted service, which does not exist yet.',
};

function useSetSharingMode(company: Company) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (mode: OperatorAuthMode) =>
      ipc.companies.update({
        companyId: company.id,
        settings: {
          ...company.settings,
          sharing: { ...(company.settings.sharing ?? { readiness: 'ready' }), mode },
        },
      }),
    // Awaited, so the pads stay on the choice until the stored one is back.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['companies'] }),
        queryClient.invalidateQueries({ queryKey: ['operators', 'sharing-readiness', company.id] }),
      ]),
  });
}

export function SharingPlate({ company }: { company: Company }) {
  const readinessQuery = useSharingReadiness(company.id);
  const { data: invites = [] } = useOperatorInvites(company.id);
  const saveMode = useSetSharingMode(company);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setAutonomySubview = useAppStore((state) => state.setAutonomySubview);
  const pendingInvites = invites.filter((invite) => invite.status === 'pending').length;

  function openAccess() {
    setAutonomySubview('access');
    setActiveView('autonomy');
  }

  return (
    <SettingsPlate
      title="Sharing"
      query={readinessQuery}
      values={readinessQuery.data}
      saves={[saveMode]}
    >
      {(sharing) => {
        const mode = saveMode.isPending ? saveMode.variables : sharing.configuredMode;
        return (
          <>
            <RadioPads
              label="Who runs this workspace"
              options={MODE_OPTIONS}
              value={mode}
              onChange={(next) => saveMode.mutate(next)}
              disabled={saveMode.isPending}
            />
            {sharing.missingRequirements.length > 0 ? (
              <ul className="space-y-1 text-body-sm text-hold">
                {sharing.missingRequirements.map((requirement) => (
                  <li key={requirement}>{requirement}</li>
                ))}
              </ul>
            ) : null}
            <SettingRows>
              {sharing.modeReadiness.map((entry) => (
                <SettingRow
                  key={entry.mode}
                  label={AUTH_MODE_LABELS[entry.mode]}
                  hint={MODE_HINTS[entry.mode]}
                >
                  {entry.mode === sharing.effectiveMode ? (
                    <span className="text-caption text-muted-foreground">In effect</span>
                  ) : null}
                  <Lamp {...READINESS_STATES[entry.readiness]} />
                </SettingRow>
              ))}
              <SettingRow
                label="Operators, invites and cloud link"
                hint={[
                  plural(sharing.operatorCount, 'operator'),
                  plural(sharing.ownerCount, 'owner'),
                  `${plural(pendingInvites, 'invite')} waiting`,
                  `last export ${formatDateTime(sharing.lastExportedAt, 'never')}`,
                ].join(', ')}
              >
                <Button size="xs" variant="outline" onClick={openAccess}>
                  Open Access
                </Button>
              </SettingRow>
            </SettingRows>
          </>
        );
      }}
    </SettingsPlate>
  );
}
