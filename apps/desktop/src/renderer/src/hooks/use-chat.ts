import { skipToken, useQuery } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

export function useChatMessages(threadId: string | null) {
  return useQuery({
    queryKey: ['chat', threadId],
    queryFn: threadId !== null && threadId.length > 0 ? () => ipc.chat.list(threadId) : skipToken,
    refetchInterval: false,
  });
}

/**
 * What is on its way in a thread, for a window that missed the events: whether a
 * reply is being written, and what waits for one, which is kept over a restart.
 */
export function usePendingReplies(threadId: string | null) {
  return useQuery({
    queryKey: ['chat-waiting', threadId],
    queryFn: threadId ? () => ipc.chat.getPending(threadId) : skipToken,
  });
}

/** Every thread in the company. The main process opens most of them. */
export function useThreadList(companyId: string | null) {
  return useQuery({
    queryKey: ['threads', companyId],
    queryFn:
      companyId !== null && companyId.length > 0
        ? () => ipc.chat.listThreads(companyId)
        : skipToken,
    refetchInterval: false,
  });
}
