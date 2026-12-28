import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { sendDirectMessage, stopDirectReply } from './direct-messages.js';

import { usePendingReplies } from '@/hooks/use-chat.js';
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
  const { data: pending } = usePendingReplies(threadId);
  const waiting = pending?.waiting ?? [];
  const hasTurn = useAppStore((s) => threadId !== null && s.turns[threadId] !== undefined);
  // A reloaded window knows no turn until its reply says something more.
  const isReplying = hasTurn || pending?.isReplying === true;
  const isStopping = useAppStore((s) => threadId !== null && s.stoppingThreads.includes(threadId));
  const failure = useAppStore((s) => {
    const last = s.employeeLive[employeeId]?.lastFailure;
    return last?.threadId === threadId ? last.error : null;
  });
  const opening = useOpenThread(employeeId, threadId);

  const send = useMutation({
    mutationFn: (content: string) => sendDirectMessage(client, { threadId, employeeId, content }),
    onSuccess: (sent) => showThread(employeeId, sent.threadId),
  });
  const stop = useMutation({
    mutationFn: (stopThreadId: string) => stopDirectReply(client, stopThreadId),
  });

  return {
    threadId,
    openError: opening.error,
    reopen: () => opening.mutate(),
    isSending: send.isPending,
    /** A reply is being written, or a message waits for one. */
    isBusy: isReplying || isStopping || waiting.length > 0,
    isStopping,
    /** Messages behind the one that is being answered, or that is next. */
    queuedCount: isReplying ? waiting.length : Math.max(0, waiting.length - 1),
    /** What the next reply waits for, in the words of the main process. */
    heldBecause: isReplying ? null : (waiting[0]?.heldBecause ?? null),
    failure,
    error: send.error ?? stop.error,
    // A new attempt clears the last failure. A reset while one is still running would hide its outcome.
    send: (content: string, sent: () => void) => {
      if (!stop.isPending) stop.reset();
      send.mutate(content, { onSuccess: sent });
    },
    stop: () => {
      if (!send.isPending) send.reset();
      if (threadId) stop.mutate(threadId);
    },
  };
}
