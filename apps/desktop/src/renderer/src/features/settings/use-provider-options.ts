import { isUnreadableProviderId } from '@team-x/shared-types';

import { useProviders } from '@/hooks/use-providers.js';

interface ProviderOption {
  value: string;
  label: string;
}

/**
 * Configured providers for a select, led by what counts without a choice. One that is off or gone
 * says so, because it stops the work of whoever is set to it. A saved id that no longer exists
 * stays listed.
 */
export function useProviderOptions(
  saved: string | undefined,
  unchosen: ProviderOption = { value: 'auto', label: 'Automatic' },
): ProviderOption[] {
  const { data: providers } = useProviders();
  const options = [
    unchosen,
    ...(providers ?? []).map((provider) => ({
      value: provider.id,
      label: provider.enabled ? provider.name : `${provider.name} (off)`,
    })),
  ];
  if (saved === undefined || options.some((option) => option.value === saved)) return options;
  return [...options, { value: saved, label: missingLabel(saved, providers !== undefined) }];
}

/** Nobody knows a random id, and in a narrow select it would push the word that counts out of sight. */
function missingLabel(id: string, isRemoved: boolean): string {
  if (isUnreadableProviderId(id)) return isRemoved ? 'Removed provider' : 'Loading';
  return isRemoved ? `${id} (removed)` : id;
}
