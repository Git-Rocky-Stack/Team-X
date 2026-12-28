import { useMutation } from '@tanstack/react-query';
import type { CompaniesCreateRequest, CompaniesCreateResponse } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

/** Creates a workspace. Its `company.created` event refreshes the list, so nothing does here. */
export function useCreateCompany() {
  return useMutation<CompaniesCreateResponse, Error, CompaniesCreateRequest>({
    mutationFn: (req) => ipc.companies.create(req),
  });
}
