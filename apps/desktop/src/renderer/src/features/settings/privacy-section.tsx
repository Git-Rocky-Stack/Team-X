import {
  PRIVACY_TIER_PROVIDER_LABEL,
  type PrivacyTier,
  type SettingsGetPrivacyResponse,
} from '@team-x/shared-types';

import { providerKind } from './provider-kinds.js';
import { SettingRow, SettingRows } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { Lamp, Plate, Tag } from '@/components/console/index.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { usePrivacySettings, useSetPrivacy } from '@/hooks/use-settings.js';
import { PRIVACY_TIER_LABEL } from '@/lib/privacy-tiers.js';

const TIERS: { value: PrivacyTier; label: string; hint: string }[] = [
  {
    value: 'local',
    label: PRIVACY_TIER_LABEL.local,
    hint: 'Only models on this machine, such as Ollama. Nothing leaves it.',
  },
  {
    value: 'open-source-cloud',
    label: PRIVACY_TIER_LABEL['open-source-cloud'],
    hint: 'Local models, and cloud services that run open models, such as Groq or Together AI.',
  },
  {
    value: 'proprietary-cloud',
    label: PRIVACY_TIER_LABEL['proprietary-cloud'],
    hint: 'No limit. Includes Anthropic, OpenAI and Google.',
  },
];

/**
 * How far work may travel. The main process refuses any run on a provider
 * above the tier, so the plate names those providers before a run fails.
 */
export function PrivacySection() {
  const privacyQuery = usePrivacySettings();
  const savePrivacy = useSetPrivacy();
  const { values, set } = useSettingsDraft(privacyQuery.data, ({ maxTier = 'local' }) =>
    savePrivacy.mutateAsync({ maxTier }),
  );

  return (
    <>
      <SettingsPlate
        title="Privacy tier"
        query={privacyQuery}
        values={values}
        saves={[savePrivacy]}
      >
        {(privacy) => (
          <>
            <RadioPads
              label="Work may be sent to"
              options={TIERS}
              value={privacy.maxTier}
              onChange={(next) => set('maxTier', next)}
              hint={TIERS.find((tier) => tier.value === privacy.maxTier)?.hint}
            />
            <BlockedProviders privacy={privacy} />
          </>
        )}
      </SettingsPlate>
      {values && values.availableProviders.length > 0 ? (
        <Plate title="Provider access">
          <SettingRows>
            {values.availableProviders.map((provider) => (
              <SettingRow
                key={provider.id}
                label={provider.name}
                hint={
                  provider.name === providerKind(provider.kind).label
                    ? PRIVACY_TIER_PROVIDER_LABEL[provider.privacyTier]
                    : `${PRIVACY_TIER_PROVIDER_LABEL[provider.privacyTier]}, ${providerKind(provider.kind).label}`
                }
              >
                <Lamp
                  label={provider.allowed ? 'Allowed' : 'Blocked'}
                  tone={provider.allowed ? 'go' : 'off'}
                />
              </SettingRow>
            ))}
          </SettingRows>
        </Plate>
      ) : null}
    </>
  );
}

/** What the saved tier stops: providers that are set up and switched on, but above it. */
function BlockedProviders({ privacy }: { privacy: SettingsGetPrivacyResponse }) {
  const { blockedProviders, maxTier, retrievalEmbeddingProviderId } = privacy;
  const tierLabel = TIERS.find((tier) => tier.value === maxTier)?.label ?? maxTier;
  const retrieval = blockedProviders.find((entry) => entry.id === retrievalEmbeddingProviderId);

  return (
    <div className="tray px-4 py-3" data-privacy-blocked="">
      {blockedProviders.length === 0 ? (
        <div className="flex items-center justify-between gap-6">
          <p className="text-body-sm">No configured provider is blocked at this tier.</p>
          <Lamp label="Clear" tone="go" />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="max-w-[72ch] text-body-sm">
            Employees on these providers will refuse to run under {tierLabel}. Move them to an
            allowed provider or raise the tier.
          </p>
          {retrieval ? (
            <p className="max-w-[72ch] text-body-sm">
              Retrieval embeds through {retrieval.name}: chats keep ticket, goal, project and vault
              context, but searching by meaning stops and new content is not indexed. Choose an
              allowed embedding provider under Providers, or raise the tier and rebuild the index.
            </p>
          ) : null}
          <ul className="divide-y divide-hairline border-t border-hairline">
            {blockedProviders.map((provider) => (
              <li
                key={provider.id}
                className="flex items-center justify-between gap-3 py-2 last:pb-0"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-body-strong">{provider.name}</span>
                  <Tag>{PRIVACY_TIER_PROVIDER_LABEL[provider.privacyTier]}</Tag>
                  {provider === retrieval ? <Tag>Retrieval</Tag> : null}
                </span>
                <Lamp label="Blocked" tone="fault" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
