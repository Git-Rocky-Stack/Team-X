import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { sendDirectMessage, stopDirectReply } from './direct-messages.js';

import { ipc } from '@/lib/ipc.js';
import { useAppStore } from '@/store/app-store.js';

/** Shows the thread, unless the user has moved on while it was being found. */
function showThread(employeeId: string, threadId: string) {
  const { selectedEmployeeId, activeThreadId, setActiveThreadId } = useAppStore.getState();
  if (selectedEmployeeId === employeeId && activeThreadId === null) setActiveThreadId(threadId);
}

/**
 * Finds the thread of the open line. The first visit creates it, so the lists
 * of conversations have to pick it up.
 */
function useOpenThread(employeeId: string, threadId: string | null) {
  const client = useQueryClient();
  const opening = useMutation({
    mutationFn: () => ipc.chat.resolveThread({ employeeId }),
    onSuccess: (found) => {
      showThread(employeeId, found.threadId);
      void client.invalidateQueries({ queryKey: ['threads'] });
    },
  });
  const { mutate: open } = opening;
  useEffect(() => {
    if (threadId === null) open();
  }, [threadId, open]);
  return opening;
}

/** The user's line with one employee: what is on its way, and what can be done about it. */
export function useDirectChat(employeeId: string) {
  const client = useQueryClient();
  const threadId = useAppStore((s) => s.activeThreadId);
  const chat = useAppStore((s) => (threadId ? s.directChats[threadId] : undefined));
  const isReplying = useAppStore((s) => threadId !== null && s.turns[threadId] !== undefined);
  const failure = useAppStore((s) => {
    const last = s.employeeLive[employeeId]?.lastFailure;
    return last?.threadId === threadId ? last.error : null;
  });
  const queueDirectMessage = useAppStore((s) => s.queueDirectMessage);
  const updateDirectChat = useAppStore((s) => s.updateDirectChat);
  const opening = useOpenThread(employeeId, threadId);

  const send = useMutation({
    mutationFn: (content: string) => sendDirectMessage(client, { threadId, employeeId, content }),
    onSuccess: (sent) => showThread(employeeId, sent.threadId),
  });
  const stop = useMutation({
    mutationFn: (stopThreadId: string) => stopDirectReply(stopThreadId, employeeId),
  });

  const queuedCount = chat?.queuedMessages.length ?? 0;
  const isBusy =
    isReplying || send.isPending || Boolean(chat?.awaitingReply) || Boolean(chat?.isStopping);

  return {
    threadId,
    openError: opening.error,
    reopen: () => opening.mutate(),
    isBusy,
    isStopping: stop.isPending || Boolean(chat?.isStopping),
    /** New messages join the queue instead of going out. */
    queues: threadId !== null && (isBusy || queuedCount > 0),
    queuedCount,
    heldBecause: chat?.heldBecause ?? null,
    /** Why the queue has stopped, until the user retries or writes again. */
    queueError: chat?.sendError ?? null,
    failure,
    error: send.error ?? stop.error,
    send: (content: string, sent: () => void) => {
      stop.reset();
      send.mutate(content, { onSuccess: sent });
    },
    queue: (content: string) => {
      if (threadId) queueDirectMessage(threadId, employeeId, content);
    },
    retryQueue: () => {
      if (threadId) updateDirectChat(threadId, employeeId, { sendError: null });
    },
    stop: () => {
      if (threadId) stop.mutate(threadId);
    },
  };
}
