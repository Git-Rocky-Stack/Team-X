import type { PrivacyTier, ProviderKind } from '@team-x/shared-types';

interface ProviderKindInfo {
  value: ProviderKind;
  label: string;
  /** Privacy tier a new provider of this kind starts at. */
  defaultTier: PrivacyTier;
  needsKey: boolean;
  needsBaseUrl: boolean;
}

/** Every kind of provider that can be added, in the order the dialog offers them. */
export const PROVIDER_KINDS: readonly ProviderKindInfo[] = [
  {
    value: 'anthropic',
    label: 'Anthropic',
    defaultTier: 'proprietary-cloud',
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    value: 'openai',
    label: 'OpenAI',
    defaultTier: 'proprietary-cloud',
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    value: 'google',
    label: 'Google AI',
    defaultTier: 'proprietary-cloud',
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    value: 'groq',
    label: 'Groq',
    defaultTier: 'open-source-cloud',
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    value: 'openrouter',
    label: 'OpenRouter',
    // It also passes work on to Anthropic, OpenAI and Google.
    defaultTier: 'proprietary-cloud',
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    value: 'together',
    label: 'Together AI',
    defaultTier: 'open-source-cloud',
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    value: 'fireworks',
    label: 'Fireworks AI',
    defaultTier: 'open-source-cloud',
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    value: 'ollama',
    label: 'Ollama',
    defaultTier: 'local',
    needsKey: false,
    needsBaseUrl: false,
  },
  {
    value: 'custom-openai',
    label: 'OpenAI-compatible',
    defaultTier: 'proprietary-cloud',
    needsKey: true,
    needsBaseUrl: true,
  },
];

/** A kind this build does not list shows as itself, and is assumed to take a key. */
export function providerKind(
  kind: ProviderKind,
): Pick<ProviderKindInfo, 'label' | 'needsKey' | 'needsBaseUrl'> {
  return (
    PROVIDER_KINDS.find((entry) => entry.value === kind) ?? {
      label: kind,
      needsKey: true,
      needsBaseUrl: false,
    }
  );
}
