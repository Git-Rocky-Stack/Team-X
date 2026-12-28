import { useCallback } from 'react';

import { useAppStore } from '@/store/app-store.js';

/** Leaves for Tickets with one ticket open. Changing view clears the open ticket, so it goes first. */
export function useOpenTicket(): (ticketId: string) => void {
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setActiveTicketId = useAppStore((state) => state.setActiveTicketId);
  return useCallback(
    (ticketId) => {
      setActiveView('tickets');
      setActiveTicketId(ticketId);
    },
    [setActiveView, setActiveTicketId],
  );
}
