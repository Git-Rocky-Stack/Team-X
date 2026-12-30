import { RagIndexPlate } from './rag-index-plate.js';
import {
  NumberSetting,
  SelectSetting,
  SettingRows,
  SliderSetting,
  SwitchSetting,
  TextSetting,
} from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useProviderOptions } from './use-provider-options.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { useRagConfig, useSetRagConfig } from '@/hooks/use-rag.js';
import { useAppStore } from '@/store/app-store.js';

export function RagSection() {
  const companyId = useAppStore((state) => state.companyId);
  const configQuery = useRagConfig();
  const saveConfig = useSetRagConfig();
  const { values, set } = useSettingsDraft(configQuery.data, saveConfig.mutateAsync);
  const providerOptions = useProviderOptions(values?.embeddingProvider);

  return (
    <>
      <SettingsPlate title="Retrieval" query={configQuery} values={values} saves={[saveConfig]}>
        {(config) => {
          const off = !config.ragEnabled;
          return (
            <SettingRows>
              <SwitchSetting
                id="rag-enabled-toggle"
                label="Add context to prompts"
                hint="Finds related messages, meeting minutes, tickets, goals, projects and files for each run, once a provider and a model are chosen below. The Copilot can search them too. Switching it takes effect after a restart, and so does every change to its provider, model or vector size. When you switch that provider off or remove it, it gets nothing from then on. Press Rebuild below once you use one again: it adds what was written in between."
                value={config.ragEnabled}
                onSave={(next) => set('ragEnabled', next)}
              />
              <SelectSetting
                id="rag-embedding-provider"
                label="Embedding provider"
                hint="Makes the index, so it gets the text of messages, meeting minutes, tickets, goals and projects, and the names and text of all files except those that can hold passwords, such as .env, credentials.json and secrets.yaml. Employees and the Copilot can then get passages of any of them, attached or not. On Automatic, nothing is looked up."
                value={config.embeddingProvider}
                options={providerOptions}
                disabled={off}
                onSave={(next) => set('embeddingProvider', next)}
              />
              <TextSetting
                id="rag-embedding-model"
                label="Embedding model"
                hint="A model of this provider that makes embeddings. On auto, nothing is looked up."
                value={config.embeddingModel}
                emptyValue="auto"
                placeholder="auto"
                disabled={off}
                onSave={(next) => set('embeddingModel', next)}
              />
              <NumberSetting
                id="rag-embedding-dimension"
                label="Vector size"
                hint="Must match the embedding model, for example 768 or 1536."
                value={config.embeddingDimension}
                min={1}
                max={4096}
                disabled={off}
                onSave={(next) => set('embeddingDimension', next)}
              />
              <NumberSetting
                id="rag-top-k"
                label="Matches per run"
                hint="How many passages to look up, 1 to 20."
                value={config.ragTopK}
                min={1}
                max={20}
                disabled={off}
                onSave={(next) => set('ragTopK', next)}
              />
              <SliderSetting
                id="rag-threshold"
                label="Match strictness"
                hint="How close a passage must be to count. Higher is stricter."
                value={config.ragThreshold}
                min={0}
                max={1}
                step={0.05}
                format={(value) => value.toFixed(2)}
                disabled={off}
                onSave={(next) => set('ragThreshold', next)}
              />
              <NumberSetting
                id="rag-max-tokens"
                label="Context size"
                hint="Tokens the added passages may use, 100 to 4,000."
                value={config.ragMaxTokens}
                min={100}
                max={4000}
                step={100}
                disabled={off}
                onSave={(next) => set('ragMaxTokens', next)}
              />
            </SettingRows>
          );
        }}
      </SettingsPlate>
      <RagIndexPlate key={companyId} />
    </>
  );
}
