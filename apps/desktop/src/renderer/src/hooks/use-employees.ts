import { skipToken, useQuery } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

export function useEmployees(companyId: string | null) {
  return useQuery({
    queryKey: ['employees', companyId],
    queryFn:
      companyId !== null && companyId.length > 0 ? () => ipc.employees.list(companyId) : skipToken,
  });
}

/**
 * Everyone who has worked here, those who were fired and the Copilot included.
 * It names who did past work, so it is never a list to choose someone from.
 */
export function useEveryEmployee(companyId: string | null) {
  return useQuery({
    queryKey: ['employee-names', companyId],
    queryFn: companyId
      ? () => ipc.employees.list(companyId, { includeFired: true, includeCopilot: true })
      : skipToken,
  });
}
