import { skipToken, useQuery } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

export function useChatMessages(threadId: string | null) {
  return useQuery({
    queryKey: ['chat', threadId],
    queryFn: threadId !== null && threadId.length > 0 ? () => ipc.chat.list(threadId) : skipToken,
    refetchInterval: false,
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
