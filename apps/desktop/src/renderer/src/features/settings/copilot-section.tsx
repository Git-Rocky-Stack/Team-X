import {
  COPILOT_CATEGORIES,
  COPILOT_CATEGORY_WEIGHT_CLAMP,
  COPILOT_SETTINGS_CLAMPS,
  type CopilotCategory,
} from '@team-x/shared-types';

import { COPILOT_CATEGORY_LABEL, formatCopilotWeightLabel } from '../copilot/copilot-helpers.js';

import { Fader, NumberSetting, SettingRow, SettingRows, SwitchSetting } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { Switch } from '@/components/ui/switch.js';
import {
  useCopilotSettings,
  useCopilotWeights,
  useSetCopilot,
  useSetCopilotWeights,
} from '@/hooks/use-settings.js';
import { useAppStore } from '@/store/app-store.js';

const { intervalMinutes } = COPILOT_SETTINGS_CLAMPS;

export function CopilotSection() {
  const companyId = useAppStore((state) => state.companyId);
  return companyId ? (
    <CopilotPlates key={companyId} companyId={companyId} />
  ) : (
    <Plate title="Copilot">
      <SubviewState state="empty" title="Select a workspace to set up Copilot" />
    </Plate>
  );
}

function CopilotPlates({ companyId }: { companyId: string }) {
  const settingsQuery = useCopilotSettings();
  const weightsQuery = useCopilotWeights(companyId);
  const saveSettings = useSetCopilot();
  const saveWeights = useSetCopilotWeights();
  const settings = useSettingsDraft(settingsQuery.data, (changes) =>
    saveSettings.mutateAsync({ companyId, ...changes }),
  );
  const weights = useSettingsDraft(weightsQuery.data?.weights, (changes) =>
    saveWeights.mutateAsync({ companyId, weights: changes }),
  );

  /** With nothing selected the main process watches everything, so the switches say so. */
  function toggleCategory(category: CopilotCategory, on: boolean) {
    const next = COPILOT_CATEGORIES.filter((entry) =>
      entry === category ? on : settings.values?.categories.includes(entry),
    );
    settings.set('categories', next.length === 0 ? [...COPILOT_CATEGORIES] : next);
  }

  return (
    <>
      <SettingsPlate
        title="Copilot"
        query={settingsQuery}
        values={settings.values}
        saves={[saveSettings]}
      >
        {(values) => (
          <SettingRows>
            <SwitchSetting
              id="copilot-enabled"
              label="Watch this workspace"
              hint="Copilot reads activity and suggests what to do next."
              value={values.enabled}
              onSave={(next) => settings.set('enabled', next)}
            />
            <NumberSetting
              id="copilot-interval-minutes"
              label="Minutes between checks"
              hint={`${intervalMinutes.min} to ${intervalMinutes.max}, normally ${intervalMinutes.default}.`}
              value={values.intervalMinutes}
              min={intervalMinutes.min}
              max={intervalMinutes.max}
              onSave={(next) => settings.set('intervalMinutes', next)}
            />
          </SettingRows>
        )}
      </SettingsPlate>

      <SettingsPlate
        title="Copilot topics"
        query={settingsQuery.isError ? settingsQuery : weightsQuery}
        values={
          settings.values && weights.values
            ? { categories: settings.values.categories, weights: weights.values }
            : undefined
        }
        saves={[saveWeights]}
      >
        {(values) => (
          <>
            <p className="max-w-[72ch] text-body-sm text-muted-foreground">
              Raise a topic to see more of it, lower it to see less. Switching the last one off
              switches all of them back on.
            </p>
            <SettingRows>
              {COPILOT_CATEGORIES.map((category) => {
                const label = COPILOT_CATEGORY_LABEL[category];
                const watched = values.categories.includes(category);
                return (
                  <SettingRow
                    key={category}
                    label={label}
                    htmlFor={`copilot-weight-${category}`}
                    data-copilot-weight-category={category}
                  >
                    <Fader
                      id={`copilot-weight-${category}`}
                      value={values.weights[category]}
                      min={COPILOT_CATEGORY_WEIGHT_CLAMP.min}
                      max={COPILOT_CATEGORY_WEIGHT_CLAMP.max}
                      step={0.1}
                      format={formatCopilotWeightLabel}
                      disabled={!watched}
                      onSave={(next) => weights.set(category, next)}
                    />
                    <Switch
                      checked={watched}
                      aria-label={`Watch ${label.toLowerCase()}`}
                      onCheckedChange={(on) => toggleCategory(category, on)}
                    />
                  </SettingRow>
                );
              })}
            </SettingRows>
          </>
        )}
      </SettingsPlate>
    </>
  );
}
