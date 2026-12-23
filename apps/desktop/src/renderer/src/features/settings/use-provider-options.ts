import { useProviders } from '@/hooks/use-providers.js';

/** Configured providers for a select, led by the automatic choice. A saved id that no longer exists stays listed. */
export function useProviderOptions(saved: string | undefined): { value: string; label: string }[] {
  const { data: providers = [] } = useProviders();
  const options = [
    { value: 'auto', label: 'Automatic' },
    ...providers.map((provider) => ({
      value: provider.id,
      label: provider.enabled ? provider.name : `${provider.name} (off)`,
    })),
  ];
  return saved === undefined || options.some((option) => option.value === saved)
    ? options
    : [...options, { value: saved, label: `${saved} (removed)` }];
}
