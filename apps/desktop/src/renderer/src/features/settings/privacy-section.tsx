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
    hint: "Only providers in the Local tier, such as Ollama. Ollama's cloud models are blocked.",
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
            <p className="max-w-[72ch] text-body-sm">
              A lower tier stops the next request, but cannot call back one already sent or an
              external runtime already running.
            </p>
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

/**
 * What the saved tier stops: providers that are set up and switched on, but above it, and the cloud
 * models that a provider below it would run.
 */
function BlockedProviders({ privacy }: { privacy: SettingsGetPrivacyResponse }) {
  const { blockedProviders, blockedModels, maxTier, retrievalEmbeddingProviderId } = privacy;
  const tierLabel = TIERS.find((tier) => tier.value === maxTier)?.label ?? maxTier;
  const retrieval = blockedProviders.find((entry) => entry.id === retrievalEmbeddingProviderId);
  const retrievalModel = blockedModels.find((entry) => entry.use === 'retrieval');
  const unreadable = new Set(
    blockedModels.filter(({ reason }) => reason === 'address').map((entry) => entry.providerName),
  );
  const retrievalName = retrieval?.name ?? retrievalModel?.providerName;

  return (
    <div className="tray px-4 py-3" data-privacy-blocked="">
      {blockedProviders.length + blockedModels.length === 0 ? (
        <div className="flex items-center justify-between gap-6">
          <p className="text-body-sm">No configured provider is blocked at this tier.</p>
          <Lamp label="Clear" tone="go" />
        </div>
      ) : (
        <div className="space-y-3">
          {blockedProviders.length > 0 ? (
            <p className="max-w-[72ch] text-body-sm">
              Employees on these providers will refuse to run under {tierLabel}. Move them to an
              allowed provider or raise the tier.
            </p>
          ) : null}
          {blockedModels.some(({ reason }) => reason === 'cloud') ? (
            <p className="max-w-[72ch] text-body-sm">
              Cloud models run on Ollama&apos;s servers, and {tierLabel} blocks them. Whoever uses
              one will refuse to run. Choose a model that runs on your own server or raise the tier.
            </p>
          ) : null}
          {[...unreadable].map((name) => (
            <p key={name} className="max-w-[72ch] text-body-sm">
              {`Team-X cannot read the address of ${name}, so it cannot tell where its models run, and ${tierLabel} blocks them. Add the provider again as OpenAI-compatible, with the tier Local and an address that starts with http:// or https://. Then switch it on, and choose it wherever this one was chosen. For Ollama, any text will do as the API key.`}
            </p>
          ))}
          {retrievalName ? (
            <p className="max-w-[72ch] text-body-sm">
              Retrieval embeds through {retrievalName}: chats keep ticket, goal, project and vault
              context, but searching by meaning stops and new content is not indexed.{' '}
              {retrievalModel?.reason === 'address'
                ? 'Once you have added the provider again and switched it on, choose it as the embedding provider under Providers, restart Team-X, and rebuild the index.'
                : `Choose an allowed embedding ${retrieval ? 'provider' : 'model'} under Providers and restart Team-X, or raise the tier. Then rebuild the index.`}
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
            {blockedModels.map((entry) => (
              <li
                key={`${entry.providerId} ${entry.use}`}
                className="flex items-center justify-between gap-3 py-2 last:pb-0"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-body-strong">{entry.model}</span>
                  <Tag>
                    {entry === retrievalModel ? 'Retrieval' : `Default of ${entry.providerName}`}
                  </Tag>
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
