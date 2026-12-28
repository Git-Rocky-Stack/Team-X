import { useQuery } from '@tanstack/react-query';
import type { RoleSummary } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

const NO_ROLES: RoleSummary[] = [];

/** The roles someone can be hired into. The pack is read once, when the app starts. */
export function useRoles() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['roles'],
    queryFn: () => ipc.roles.list(),
    staleTime: Number.POSITIVE_INFINITY,
  });
  return { roles: data ?? NO_ROLES, isLoading, isError, refetch };
}
