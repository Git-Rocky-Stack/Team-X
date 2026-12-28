import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import type { DashboardEvent, Thread } from '@team-x/shared-types';
import { useEffect } from 'react';

import { payloadId, queryKeysFor } from '@/lib/event-refresh.js';
import { ipc } from '@/lib/ipc.js';

/** Threads are opened by the main process and have no event of their own: one is new when first named. */
function namesNewThread(client: QueryClient, event: DashboardEvent): boolean {
  if (event.type === 'token.delta') return false;
  const threadId = payloadId(event, 'threadId');
  if (threadId === null) return false;
  const known = client.getQueryData<Thread[]>(['threads', event.companyId]);
  return known?.some(({ id }) => id === threadId) === false;
}

/**
 * Turns main-process events into refetches, whichever view is open. A change may
 * come from an employee, the palette or a schedule, and none of those run a
 * mutation here. Mounted once, by `App`.
 */
export function useEventRefresh(): void {
  const client = useQueryClient();
  useEffect(
    () =>
      ipc.events.onDashboard((event) => {
        const keys = queryKeysFor(event);
        if (namesNewThread(client, event)) keys.push(['threads', event.companyId]);
        for (const queryKey of keys) void client.invalidateQueries({ queryKey });
      }),
    [client],
  );
}
