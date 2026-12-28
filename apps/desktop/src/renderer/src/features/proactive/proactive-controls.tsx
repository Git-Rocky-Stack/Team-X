import type { ExtensionsAutonomyMode } from '@team-x/shared-types';

import { Plate, Readout, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { Switch } from '@/components/ui/switch.js';
import {
  useProactiveSettings,
  useProactiveState,
  useScanForWork,
  useSetAutonomyMode,
  useSetProactiveEnabled,
} from '@/hooks/use-proactive.js';
import { formatRelative, plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

/** Least to most autonomous. */
const AUTONOMY_MODES: readonly { value: ExtensionsAutonomyMode; label: string }[] = [
  { value: 'conservative', label: 'Conservative' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'autonomous', label: 'Autonomous' },
];

/** What the trigger service does in each mode today, not what the name promises. */
const AUTONOMY_EFFECT: Record<ExtensionsAutonomyMode, string> = {
  conservative: 'Employees take open tickets, but do not break goals into new work.',
  balanced: 'Employees take open tickets and break goals into projects and tickets.',
  autonomous: 'The same as Balanced today. The choice is recorded in the audit log.',
};

interface ProactiveControlsProps {
  companyId: string;
}

/**
 * Whether employees start work on their own. The switch belongs to this
 * workspace; the master switch in Settings and the autonomy mode cover them all.
 */
export function ProactiveControls({ companyId }: ProactiveControlsProps) {
  const settings = useProactiveSettings();
  const state = useProactiveState(companyId);
  const setEnabled = useSetProactiveEnabled(companyId);

  if (!settings.data) {
    return (
      <Plate title="Proactive mode">
        {settings.isError ? (
          <SubviewState
            state="error"
            title="Proactive settings could not be loaded"
            action={
              <Button variant="outline" size="xs" onClick={() => void settings.refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          <SubviewState state="loading" title="Loading proactive settings" />
        )}
      </Plate>
    );
  }

  if (!settings.data.enabled) return <MasterSwitchOff />;

  // The switch moves at once, and falls back to the stored state if saving fails.
  const enabled = setEnabled.isPending ? setEnabled.variables : state.data?.enabled === true;

  return (
    <Plate
      title="Proactive mode"
      action={
        <Switch
          checked={enabled}
          onCheckedChange={(next) => setEnabled.mutate(next)}
          disabled={!state.data || setEnabled.isPending}
          aria-label="Toggle proactive mode"
        />
      }
      bodyClassName="space-y-4"
    >
      <p className="text-body-sm text-muted-foreground">
        {enabled
          ? 'Employees pick up open work without being asked.'
          : 'Employees only act when you ask.'}
      </p>
      <FormError error={setEnabled.error} />
      {enabled ? <WorkStatus companyId={companyId} /> : null}
      <AutonomyMode saved={settings.data.autonomyMode} />
    </Plate>
  );
}

function MasterSwitchOff() {
  const openSettingsSection = useAppStore((state) => state.openSettingsSection);
  return (
    <Plate title="Proactive mode">
      <SubviewState
        state="empty"
        title="Proactive mode is off for every workspace"
        description="Turn it on under Settings, Extensions. You can then switch it on here."
        action={
          <Button variant="outline" size="xs" onClick={() => openSettingsSection('extensions')}>
            Open Settings
          </Button>
        }
      />
    </Plate>
  );
}

function WorkStatus({ companyId }: { companyId: string }) {
  const { data, isError } = useProactiveState(companyId);
  const scan = useScanForWork(companyId);

  if (isError) {
    return (
      <p role="alert" className="text-caption text-fault">
        Work status could not be loaded.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        <Readout label="Active" value={String(data?.activeWork ?? 0)} />
        <Readout label="Queued" value={String(data?.queuedWork ?? 0)} />
        <Readout label="Last scan" value={formatRelative(data?.lastScanAt)} />
      </div>
      <div className="flex items-center gap-3">
        <Button variant="outline" size="xs" onClick={() => scan.mutate()} disabled={scan.isPending}>
          {scan.isPending ? 'Scanning…' : 'Scan for work'}
        </Button>
        {scan.data ? (
          <output className="text-caption text-muted-foreground">
            {scan.data.queuedCount > 0
              ? `Queued ${plural(scan.data.queuedCount, 'work item')}.`
              : 'No new work found.'}
          </output>
        ) : null}
      </div>
      <FormError error={scan.error} />
    </div>
  );
}

function AutonomyMode({ saved }: { saved: ExtensionsAutonomyMode }) {
  const setMode = useSetAutonomyMode();
  const mode = setMode.isPending ? setMode.variables : saved;
  return (
    <div className="space-y-1" data-proactive-autonomy="">
      <RadioPads
        label="Autonomy, for all workspaces"
        options={AUTONOMY_MODES}
        value={mode}
        onChange={(next) => setMode.mutate(next)}
        disabled={setMode.isPending}
        hint={AUTONOMY_EFFECT[mode]}
      />
      <FormError error={setMode.error} />
    </div>
  );
}
