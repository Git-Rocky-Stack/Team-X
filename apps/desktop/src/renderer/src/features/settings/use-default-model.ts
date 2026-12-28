import type { ProviderConfig } from '@team-x/shared-types';

import { useSettingsDraft } from './use-settings-draft.js';
import { useTypedValue } from './use-typed-value.js';

import { useUpdateProvider } from '@/hooks/use-providers.js';

/** The model a provider runs when an employee names none: typed by hand, or chosen. */
export function useDefaultModel(provider: ProviderConfig) {
  const updateProvider = useUpdateProvider();
  const { values = provider, set } = useSettingsDraft(provider, ({ defaultModel }) =>
    updateProvider.mutateAsync({
      providerId: provider.id,
      configJson: JSON.stringify({
        ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
        ...(defaultModel ? { defaultModel } : {}),
      }),
    }),
  );
  const choose = (model: string) => set('defaultModel', model);
  const typed = useTypedValue({
    saved: values.defaultModel ?? '',
    format: String,
    parse: (text) => text.trim(),
    onSave: choose,
  });
  return { typed, choose, pending: updateProvider.isPending, error: updateProvider.error };
}
