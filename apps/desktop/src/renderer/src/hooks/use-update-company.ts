import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import type { CompaniesUpdateRequest, Company } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

const COMPANIES = ['companies'];

/** A workspace after `request`. Settings are merged as main merges them: a key set to null goes. */
export function changeCompany(company: Company, request: CompaniesUpdateRequest): Company {
  const { companyId: _companyId, settings, ...fields } = request;
  const merged = Object.entries({ ...company.settings, ...settings }).filter(
    ([, value]) => value !== null && value !== undefined,
  );
  return { ...company, ...fields, settings: Object.fromEntries(merged) } as Company;
}

/** Puts a change in the cached list, so every screen shows it before the list is read again. */
export function changeCachedCompany(client: QueryClient, request: CompaniesUpdateRequest): void {
  client.setQueryData<Company[]>(COMPANIES, (companies) =>
    companies?.map((company) =>
      company.id === request.companyId ? changeCompany(company, request) : company,
    ),
  );
}

/**
 * Changes a workspace on screen at once, and back if it could not be saved.
 * Send only the settings that change: main keeps the others, and this window's
 * copy of them may be out of date.
 */
export function useUpdateCompany() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: CompaniesUpdateRequest) => ipc.companies.update(request),
    onMutate: (request) => {
      const previous = client.getQueryData<Company[]>(COMPANIES);
      changeCachedCompany(client, request);
      return { previous };
    },
    onError: (_error, _request, context) => {
      if (context?.previous) client.setQueryData(COMPANIES, context.previous);
    },
    onSettled: () => client.invalidateQueries({ queryKey: COMPANIES }),
  });
}
