import { skipToken, useQuery } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

export function useOrgChart(companyId: string | null) {
  return useQuery({
    queryKey: ['orgchart', companyId],
    queryFn:
      companyId !== null && companyId.length > 0 ? () => ipc.orgchart.get(companyId) : skipToken,
  });
}
