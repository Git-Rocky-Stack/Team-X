import { CONCURRENCY_SETTINGS_CLAMPS, type ProviderKind } from '@team-x/shared-types';

import { providerKind } from './provider-kinds.js';
import { NumberSetting, SettingRows } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { useProviders } from '@/hooks/use-providers.js';
import { useConcurrencySettings, useSetConcurrency } from '@/hooks/use-settings.js';

const { orchestratorSlots, providerCap } = CONCURRENCY_SETTINGS_CLAMPS;

/**
 * Ceilings on parallel work. Caps are stored for every kind of provider ever
 * known; only the kinds configured now are listed.
 */
export function ConcurrencySection() {
  const settingsQuery = useConcurrencySettings();
  const saveSettings = useSetConcurrency();
  const { data: providers = [] } = useProviders();
  const slots = useSettingsDraft(settingsQuery.data, ({ orchestratorSlots: next }) =>
    saveSettings.mutateAsync({ orchestratorSlots: next }),
  );
  const caps = useSettingsDraft(settingsQuery.data?.providerCaps, (changes) =>
    saveSettings.mutateAsync({ providerCaps: changes as Record<string, number> }),
  );
  const kinds = [...new Set(providers.map((provider) => provider.kind))]
    .map((kind: ProviderKind) => ({
      kind,
      label: providerKind(kind).label,
      count: providers.filter((provider) => provider.kind === kind).length,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <SettingsPlate
      title="Limits"
      query={settingsQuery}
      values={slots.values}
      saves={[saveSettings]}
    >
      {(values) => (
        <SettingRows>
          <NumberSetting
            id="orchestrator-slots"
            label="Jobs at once"
            hint={`Across all employees and providers. ${orchestratorSlots.min} to ${orchestratorSlots.max}.`}
            value={values.orchestratorSlots}
            min={orchestratorSlots.min}
            max={orchestratorSlots.max}
            onSave={(next) => slots.set('orchestratorSlots', next)}
          />
          {kinds.map(({ kind, label, count }) => (
            <NumberSetting
              key={kind}
              id={`provider-cap-${kind}`}
              label={`${label} requests at once`}
              hint={count > 1 ? `Shared by ${count} providers of this type.` : undefined}
              value={caps.values?.[kind] ?? providerCap.min}
              min={providerCap.min}
              max={providerCap.max}
              onSave={(next) => caps.set(kind, next)}
            />
          ))}
        </SettingRows>
      )}
    </SettingsPlate>
  );
}
