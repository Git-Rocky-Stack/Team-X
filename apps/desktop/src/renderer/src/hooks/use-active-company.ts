import type { Company } from '@team-x/shared-types';
import { useEffect } from 'react';

import { useCompanies } from '@/hooks/use-companies.js';
import { useAppStore } from '@/store/app-store.js';

/**
 * The open workspace. Opens the first one at launch, and another when the open
 * one has gone from the list (deleted or archived, here or by another process).
 */
export function useActiveCompany(): Company | null {
  const companyId = useAppStore((s) => s.companyId);
  const setCompanyId = useAppStore((s) => s.setCompanyId);
  const { data: companies } = useCompanies();
  const active = companies?.find((company) => company.id === companyId) ?? null;
  const fallbackId = active ? null : (companies?.[0]?.id ?? null);

  useEffect(() => {
    if (fallbackId !== null) setCompanyId(fallbackId);
  }, [fallbackId, setCompanyId]);

  return active;
}
