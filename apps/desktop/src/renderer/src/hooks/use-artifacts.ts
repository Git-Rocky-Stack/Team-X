import { useQuery } from '@tanstack/react-query';

import { autonomyClient } from '@/features/autonomy/autonomy-client.js';
import { requireString } from '@/lib/required.js';

export function useArtifacts(companyId: string | null, limit = 100) {
  return useQuery({
    queryKey: ['artifacts', companyId, limit],
    queryFn: () =>
      autonomyClient.artifacts.list({
        companyId: requireString(companyId, 'companyId'),
        limit,
      }),
    enabled: companyId !== null && companyId.length > 0,
  });
}
