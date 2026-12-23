import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DashboardEvent,
  SendChatRequest,
  StopChatRequest,
  Thread,
} from '@team-x/shared-types';
import { useEffect } from 'react';

import { ipc } from '@/lib/ipc.js';
import { useAppStore } from '@/store/app-store.js';

export function useChatMessages(threadId: string | null) {
  return useQuery({
    queryKey: ['chat', threadId],
    queryFn: threadId !== null && threadId.length > 0 ? () => ipc.chat.list(threadId) : skipToken,
    refetchInterval: false,
  });
}

export function useSendMessage() {
  const qc = useQueryClient();
  const setActiveThreadId = useAppStore((s) => s.setActiveThreadId);

  return useMutation({
    mutationFn: (req: SendChatRequest) => ipc.chat.send(req),
    onSuccess: (data) => {
      // Cache the resolved thread id so subsequent sends in the same
      // drawer session go to the same thread (no more 'auto').
      setActiveThreadId(data.threadId);
      // Refetch the message list so the user's message appears in the
      // chat immediately (before the assistant reply streams in).
      qc.invalidateQueries({ queryKey: ['chat', data.threadId] });
    },
  });
}

export function useStopChat() {
  return useMutation({ mutationFn: (req: StopChatRequest) => ipc.chat.stop(req) });
}

/** The thread an event took place in, if it names one. */
function eventThreadId(event: DashboardEvent): string | null {
  const payload = event.payload as { threadId?: unknown } | null;
  return typeof payload?.threadId === 'string' ? payload.threadId : null;
}

/**
 * Every thread in the company. Most are opened by the main process (a ticket,
 * a meeting, two employees talking), so the list refreshes as soon as an event
 * names a thread it does not hold, and when a Copilot run ends.
 */
export function useThreadList(companyId: string | null) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!companyId) return;
    const unsubscribe = ipc.events.onDashboard((event: DashboardEvent) => {
      if (event.companyId !== companyId || event.type === 'token.delta') return;
      const threadId = eventThreadId(event);
      const known = qc.getQueryData<Thread[]>(['threads', companyId]);
      const isNew = threadId !== null && known?.some(({ id }) => id === threadId) === false;
      if (isNew || event.type === 'agentic.completed' || event.type === 'agentic.failed') {
        qc.invalidateQueries({ queryKey: ['threads', companyId] });
      }
    });
    return unsubscribe;
  }, [companyId, qc]);

  return useQuery({
    queryKey: ['threads', companyId],
    queryFn:
      companyId !== null && companyId.length > 0
        ? () => ipc.chat.listThreads(companyId)
        : skipToken,
    refetchInterval: false,
  });
}
