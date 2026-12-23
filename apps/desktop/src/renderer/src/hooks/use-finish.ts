import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Company } from '@team-x/shared-types';
import { useCallback, useEffect } from 'react';

import type { Finish } from '@/components/console';
import { useCompanies } from '@/hooks/use-companies.js';
import { ipc } from '@/lib/ipc.js';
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
export function useFinish(): { finish: Finish; setFinish: (next: Finish) => void } {
  const queryClient = useQueryClient();
  const companyId = useAppStore((s) => s.companyId);
  const { data: companies = [] } = useCompanies();
  const company = companies.find((candidate) => candidate.id === companyId);
  const finish = finishFromTheme(company?.theme);

  const { mutate } = useMutation({
    mutationFn: ({ target, theme }: { target: Company; theme: Finish }) =>
      ipc.companies.update({
        companyId: target.id,
        theme,
        settings: { ...target.settings, theme },
      }),
    onMutate: ({ target, theme }) => {
      const previous = queryClient.getQueryData<Company[]>(['companies']);
      queryClient.setQueryData<Company[]>(['companies'], (current = []) =>
        current.map((item) =>
          item.id === target.id ? { ...item, theme, settings: { ...item.settings, theme } } : item,
        ),
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(['companies'], context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['companies'] }),
  });

  useEffect(() => {
    applyFinish(finish);
  }, [finish]);

  const setFinish = useCallback(
    (next: Finish) => {
      if (company && next !== finish) mutate({ target: company, theme: next });
    },
    [company, finish, mutate],
  );

  return { finish, setFinish };
}
