import { useQueryClient } from '@tanstack/react-query';
import type { DashboardEvent } from '@team-x/shared-types';
import { useEffect } from 'react';

import { isBoardQueueEvent } from '@/app/board-queue-unread.js';
import { ipc } from '@/lib/ipc.js';

/** Refetches what the queue panel and the Queue lamp count whenever it may have changed. */
export function useBoardQueueEventSync(companyId: string | null): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (!companyId) return;
    const unsubscribe = ipc.events.onDashboard((event: DashboardEvent) => {
      if (event.companyId !== companyId || !isBoardQueueEvent(event.type)) return;
      qc.invalidateQueries({ queryKey: ['threads', companyId] });
      qc.invalidateQueries({ queryKey: ['tickets', companyId] });
      qc.invalidateQueries({ queryKey: ['ticket-detail'] });
    });
    return unsubscribe;
  }, [companyId, qc]);
}
