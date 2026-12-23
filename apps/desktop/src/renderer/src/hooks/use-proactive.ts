import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExtensionsAutonomyMode } from '@team-x/shared-types';
import { useEffect } from 'react';

import { ipc } from '@/lib/ipc.js';

const SETTINGS_KEY = ['settings', 'proactive'] as const;
const stateKey = (companyId: string) => ['proactive', 'state', companyId] as const;

/** The master switch and the autonomy mode. Both apply to every workspace. */
export function useProactiveSettings() {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: () => ipc.settings.getProactive() });
}

export function useSetAutonomyMode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (autonomyMode: ExtensionsAutonomyMode) =>
      ipc.settings.setProactive({ autonomyMode }),
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_KEY }),
  });
}

/** One workspace's own switch and work counts, kept current by its events. */
export function useProactiveState(companyId: string) {
  const qc = useQueryClient();
  useEffect(
    () =>
      ipc.events.onDashboard((event) => {
        if (event.companyId === companyId && event.type.startsWith('proactive.')) {
          void qc.invalidateQueries({ queryKey: stateKey(companyId) });
        }
      }),
    [companyId, qc],
  );
  return useQuery({
    queryKey: stateKey(companyId),
    queryFn: () => ipc.proactive.getState({ companyId }),
    refetchInterval: 5000,
  });
}

/** Switches proactive mode for one workspace. It never touches the master switch. */
export function useSetProactiveEnabled(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => ipc.proactive.setEnabled({ companyId, enabled }),
    // Returned, so the mutation stays pending until the switch shows the saved state.
    onSuccess: () => qc.invalidateQueries({ queryKey: stateKey(companyId) }),
  });
}

export function useScanForWork(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => ipc.proactive.scanForWork({ companyId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: stateKey(companyId) });
    },
  });
}
