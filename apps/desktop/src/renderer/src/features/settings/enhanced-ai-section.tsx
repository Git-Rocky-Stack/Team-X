import {
  SelectSetting,
  SettingRows,
  SliderSetting,
  SwitchSetting,
  TextSetting,
} from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useProviderOptions } from './use-provider-options.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { useEnhancedAiConfig, useSetEnhancedAiConfig } from '@/hooks/use-enhanced-ai.js';
import { useProviders } from '@/hooks/use-providers.js';
import { useRagConfig } from '@/hooks/use-rag.js';

/** Why none of this is running, or null while it is. */
function inactiveReason(retrievalOff: boolean, noProvider: boolean): string | null {
  if (noProvider) return 'Nothing here runs until a provider is switched on.';
  if (retrievalOff) {
    return 'Nothing here runs while retrieval is off. Switch it on, then restart Team-X.';
  }
  return null;
}

export function EnhancedAiSection() {
  const configQuery = useEnhancedAiConfig();
  const saveConfig = useSetEnhancedAiConfig();
  const { data: providers } = useProviders();
  const { data: ragConfig } = useRagConfig();
  const { values, set } = useSettingsDraft(configQuery.data, saveConfig.mutateAsync);
  const providerOptions = useProviderOptions(values?.llmProvider);
  const inactive = inactiveReason(
    ragConfig?.ragEnabled === false,
    providers !== undefined && !providers.some((provider) => provider.enabled),
  );

  return (
    <SettingsPlate title="Enhanced AI" query={configQuery} values={values} saves={[saveConfig]}>
      {(config) => (
        <>
          {inactive ? <p className="text-body-sm text-hold">{inactive}</p> : null}
          <SettingRows>
            <SelectSetting
              id="ai-llm-provider"
              label="Helper provider"
              hint="Extracts facts, summarizes conversations and widens searches."
              value={config.llmProvider}
              options={providerOptions}
              onSave={(next) => set('llmProvider', next)}
            />
            <TextSetting
              id="ai-llm-model"
              label="Helper model"
              hint="Leave as auto to use the system agent’s model."
              value={config.llmModel}
              emptyValue="auto"
              placeholder="auto"
              onSave={(next) => set('llmModel', next)}
            />
            <SwitchSetting
              id="ai-query-expansion"
              label="Query expansion"
              hint="Also searches for reworded versions of each question."
              value={config.queryExpansionEnabled}
              onSave={(next) => set('queryExpansionEnabled', next)}
            />
            <SwitchSetting
              id="ai-semantic-chunking"
              label="Split at headings"
              hint="Indexes new content by heading, paragraph and code block. Rebuild the index to apply it to the rest."
              value={config.semanticChunkingEnabled}
              onSave={(next) => set('semanticChunkingEnabled', next)}
            />
            <SwitchSetting
              id="ai-long-term-memory"
              label="Long-term memory"
              hint="Keeps facts from one conversation for the next."
              value={config.longTermMemoryEnabled}
              onSave={(next) => set('longTermMemoryEnabled', next)}
            />
            <SwitchSetting
              id="ai-knowledge-graph"
              label="Knowledge graph"
              hint="Links the people, projects and terms that recur across threads."
              value={config.knowledgeGraphEnabled}
              onSave={(next) => set('knowledgeGraphEnabled', next)}
            />
            <SwitchSetting
              id="ai-tracing"
              label="Request tracing"
              hint="Records each step of a request for troubleshooting."
              value={config.tracingEnabled}
              onSave={(next) => set('tracingEnabled', next)}
            />
            <SliderSetting
              id="ai-tracing-sample-rate"
              label="Share of requests traced"
              value={config.tracingSampleRate}
              min={0}
              max={1}
              step={0.05}
              format={(value) => `${Math.round(value * 100)}%`}
              disabled={!config.tracingEnabled}
              onSave={(next) => set('tracingSampleRate', next)}
            />
          </SettingRows>
        </>
      )}
    </SettingsPlate>
  );
}
