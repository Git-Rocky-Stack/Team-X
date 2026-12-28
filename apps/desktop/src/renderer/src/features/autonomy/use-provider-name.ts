import { useCallback } from 'react';

import { useProviders } from '@/hooks/use-providers.js';
import { humanize } from '@/lib/format.js';

/** Names a provider by its id. A removed one keeps a readable form of the id. */
export function useProviderName(): (providerId: string) => string {
  const { data } = useProviders();
  return useCallback(
    (providerId) =>
      data?.find((provider) => provider.id === providerId)?.name ?? humanize(providerId),
    [data],
  );
}
