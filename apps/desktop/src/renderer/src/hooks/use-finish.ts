import { useCallback, useEffect } from 'react';

import type { Finish } from '@/components/console';
import { useCompanies } from '@/hooks/use-companies.js';
import { useUpdateCompany } from '@/hooks/use-update-company.js';
import { useAppStore } from '@/store/app-store.js';

/** Anything but an explicit `light` is the dark finish, so an unset theme matches the boot default. */
export const finishFromTheme = (theme: string | undefined): Finish =>
  theme === 'light' ? 'light' : 'dark';

/** The only runtime writer of the root theme class. `main.tsx` sets the boot default. */
export function applyFinish(finish: Finish, root: HTMLElement = document.documentElement): void {
  root.classList.toggle('dark', finish === 'dark');
}

/**
 * The finish belongs to the active company's `theme`, the same field Company
 * Settings edits. Changing it updates the cache first, so the metal turns at
 * once, and rolls back if the write fails.
 */
export function useFinish() {
  const companyId = useAppStore((s) => s.companyId);
  const { data: companies = [] } = useCompanies();
  const company = companies.find((candidate) => candidate.id === companyId);
  const finish = finishFromTheme(company?.theme);

  const { mutate, error, reset } = useUpdateCompany();

  useEffect(() => {
    applyFinish(finish);
  }, [finish]);

  const setFinish = useCallback(
    (next: Finish) => {
      if (!company || next === finish) return;
      mutate({ companyId: company.id, theme: next, settings: { theme: next } });
    },
    [company, finish, mutate],
  );

  return { finish, setFinish, error, clearError: reset };
}
