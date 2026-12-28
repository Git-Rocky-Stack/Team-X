import { MEMORY_SETTINGS_CLAMPS, MEMORY_TARGET_TOKEN_BUDGET_OPTIONS } from '@team-x/shared-types';

import { NumberSetting, SelectSetting, SettingRows } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { useMemorySettings, useSetMemorySettings } from '@/hooks/use-settings.js';

const BUDGET_OPTIONS = MEMORY_TARGET_TOKEN_BUDGET_OPTIONS.map((tokens) => ({
  value: String(tokens),
  label: `${tokens.toLocaleString()} tokens`,
}));

const { recentTurnLimit, checkpointHistoryLimit } = MEMORY_SETTINGS_CLAMPS;

export function MemorySection() {
  const settingsQuery = useMemorySettings();
  const saveSettings = useSetMemorySettings();
  const { values, set } = useSettingsDraft(settingsQuery.data, saveSettings.mutateAsync);

  function saveBudget(value: string) {
    const budget = MEMORY_TARGET_TOKEN_BUDGET_OPTIONS.find((tokens) => String(tokens) === value);
    if (budget) set('defaultTargetTokenBudget', budget);
  }

  return (
    <SettingsPlate title="Memory" query={settingsQuery} values={values} saves={[saveSettings]}>
      {(settings) => (
        <SettingRows>
          <SelectSetting
            id="memory-token-budget"
            label="Context for every agent turn"
            hint="History and memory are packed into this many tokens, from the next turn on."
            value={String(settings.defaultTargetTokenBudget)}
            options={BUDGET_OPTIONS}
            onSave={saveBudget}
          />
          <NumberSetting
            id="memory-recent-turn-limit"
            label="Recent messages kept whole"
            hint={`Older ones are condensed first. ${recentTurnLimit.min} to ${recentTurnLimit.max}.`}
            value={settings.recentTurnLimit}
            min={recentTurnLimit.min}
            max={recentTurnLimit.max}
            onSave={(next) => set('recentTurnLimit', next)}
          />
          <NumberSetting
            id="memory-checkpoint-history-limit"
            label="Checkpoints listed"
            hint={`How many the Autonomy memory view shows. ${checkpointHistoryLimit.min} to ${checkpointHistoryLimit.max}.`}
            value={settings.checkpointHistoryLimit}
            min={checkpointHistoryLimit.min}
            max={checkpointHistoryLimit.max}
            onSave={(next) => set('checkpointHistoryLimit', next)}
          />
        </SettingRows>
      )}
    </SettingsPlate>
  );
}
