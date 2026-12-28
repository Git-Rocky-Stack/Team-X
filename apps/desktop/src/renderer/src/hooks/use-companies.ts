import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Company } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

const COMPANIES = ['companies'];

const isArchived = (company: Company) => company.status === 'archived';
const open = (companies: Company[]) => companies.filter((company) => !isArchived(company));
const archived = (companies: Company[]) => companies.filter(isArchived);

/**
 * The workspaces that can be opened. Every reader shares one cached list,
 * archived rows included; each hook here picks its own part of it.
 */
export function useCompanies() {
  return useQuery({ queryKey: COMPANIES, queryFn: () => ipc.companies.list(), select: open });
}

export function useArchivedCompanies() {
  return useQuery({ queryKey: COMPANIES, queryFn: () => ipc.companies.list(), select: archived });
}

export function useRestoreCompany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (companyId: string) => ipc.companies.restore(companyId),
    // Returned, so the row stays pending until it leaves the archived list.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: COMPANIES }),
  });
}
