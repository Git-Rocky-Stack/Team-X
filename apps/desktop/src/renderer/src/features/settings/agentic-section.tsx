import { AGENTIC_SETTINGS_CLAMPS } from '@team-x/shared-types';

import { NumberSetting, SettingRows } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { useAgenticSettings, useSetAgentic } from '@/hooks/use-settings.js';

const { maxSteps, maxTokens, timeoutMs } = AGENTIC_SETTINGS_CLAMPS;
const seconds = (ms: number) => Math.round(ms / 1000);

/** Limits on one multi-step run. A run that reaches any of them stops there. */
export function AgenticSection() {
  const settingsQuery = useAgenticSettings();
  const saveSettings = useSetAgentic();
  const { values, set } = useSettingsDraft(settingsQuery.data, saveSettings.mutateAsync);

  return (
    <SettingsPlate title="Run limits" query={settingsQuery} values={values} saves={[saveSettings]}>
      {(settings) => (
        <SettingRows>
          <NumberSetting
            id="agentic-max-steps"
            label="Steps per run"
            hint={`One step is a model call and the tools it asks for. ${maxSteps.min} to ${maxSteps.max}, normally ${maxSteps.default}.`}
            value={settings.maxSteps}
            min={maxSteps.min}
            max={maxSteps.max}
            onSave={(next) => set('maxSteps', next)}
          />
          <NumberSetting
            id="agentic-max-tokens"
            label="Tokens per run"
            hint={`Counted across every step. ${maxTokens.min.toLocaleString()} to ${maxTokens.max.toLocaleString()}, normally ${maxTokens.default.toLocaleString()}.`}
            value={settings.maxTokens}
            min={maxTokens.min}
            max={maxTokens.max}
            step={100}
            onSave={(next) => set('maxTokens', next)}
          />
          <NumberSetting
            id="agentic-timeout"
            label="Seconds per run"
            hint={`${seconds(timeoutMs.min)} to ${seconds(timeoutMs.max)}, normally ${seconds(timeoutMs.default)}.`}
            value={seconds(settings.timeoutMs)}
            min={seconds(timeoutMs.min)}
            max={seconds(timeoutMs.max)}
            step={10}
            onSave={(next) => set('timeoutMs', next * 1000)}
          />
        </SettingRows>
      )}
    </SettingsPlate>
  );
}
