import { useQueryClient } from '@tanstack/react-query';
import type { RuntimeStrategy } from '@team-x/shared-types';

import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { Plate, Readout } from '@/components/console/index.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { useRuntimeSettings, useSetRuntime } from '@/hooks/use-settings.js';

const STRATEGIES: { value: RuntimeStrategy; label: string; hint: string }[] = [
  { value: 'auto', label: 'Automatic', hint: 'Team-X picks one of the others from this hardware.' },
  { value: 'lean', label: 'Lean', hint: 'Two jobs at once, for small or busy machines.' },
  { value: 'hybrid', label: 'Hybrid', hint: 'Four jobs at once, on local and cloud providers.' },
  { value: 'always-on', label: 'Full', hint: 'Eight jobs at once, best with cloud providers.' },
];

export function RuntimeSection() {
  const runtimeQuery = useRuntimeSettings();
  const saveRuntime = useSetRuntime();
  const queryClient = useQueryClient();
  const { values, set } = useSettingsDraft(runtimeQuery.data, async ({ strategy = 'auto' }) => {
    await saveRuntime.mutateAsync({ strategy });
    // A strategy also sets how many jobs run at once, which Limits shows below.
    await queryClient.invalidateQueries({ queryKey: ['settings', 'concurrency'] });
  });
  const hardware = runtimeQuery.data?.hardwareProfile;

  return (
    <>
      <SettingsPlate title="Performance" query={runtimeQuery} values={values} saves={[saveRuntime]}>
        {({ strategy }) => (
          <RadioPads
            label="Work at once"
            options={STRATEGIES}
            value={strategy}
            onChange={(next) => set('strategy', next)}
            hint={STRATEGIES.find((option) => option.value === strategy)?.hint}
          />
        )}
      </SettingsPlate>
      {hardware ? (
        <Plate title="This machine" bodyClassName="flex flex-wrap gap-x-12 gap-y-4">
          <Readout label="Processor cores" value={String(hardware.cpuCores)} />
          <Readout label="Memory" value={`${hardware.totalRamGb} GB`} />
          {hardware.gpuVramGb ? (
            <Readout label="Graphics memory" value={`${hardware.gpuVramGb} GB`} />
          ) : null}
          <Readout
            label="Graphics card"
            value={hardware.gpuDetected ? (hardware.gpuName ?? 'Detected') : 'Not detected'}
          />
        </Plate>
      ) : null}
    </>
  );
}
