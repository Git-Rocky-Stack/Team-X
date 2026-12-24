import type { QueryClient } from '@tanstack/react-query';
import { AUTO_THREAD_ID } from '@team-x/shared-types';

import { errorMessage } from '@/lib/errors.js';
import { ipc } from '@/lib/ipc.js';
import { useAppStore } from '@/store/app-store.js';
import { nextDeliverable } from '@/store/direct-chats.js';

interface DirectMessage {
  /** Null while the line is still being opened. The main process then finds its thread. */
  threadId: string | null;
  employeeId: string;
  content: string;
}

async function post(client: QueryClient, { threadId, employeeId, content }: DirectMessage) {
  useAppStore.getState().clearEmployeeFailure(employeeId);
  const sent = await ipc.chat.send({ threadId: threadId ?? AUTO_THREAD_ID, employeeId, content });
  void client.invalidateQueries({ queryKey: ['chat', sent.threadId] });
  return sent;
}

/** Sends one message, and marks its line as waiting for the reply. */
export async function sendDirectMessage(client: QueryClient, message: DirectMessage) {
  const { threadId, employeeId } = message;
  const { updateDirectChat } = useAppStore.getState();
  if (threadId) updateDirectChat(threadId, employeeId, { awaitingReply: true, heldBecause: null });
  try {
    return await post(client, message);
  } catch (error) {
    if (threadId) updateDirectChat(threadId, employeeId, { awaitingReply: false });
    throw error;
  }
}

/** Sends the oldest queued message of a line, and puts it back if that fails. */
async function deliverNext(client: QueryClient, threadId: string): Promise<void> {
  const { directChats, updateDirectChat } = useAppStore.getState();
  const chat = directChats[threadId];
  const [content, ...rest] = chat?.queuedMessages ?? [];
  if (!chat || content === undefined) return;
  const { employeeId } = chat;
  // Taken off the queue and marked as waiting in one step, so it can never go out twice.
  updateDirectChat(threadId, employeeId, { queuedMessages: rest, awaitingReply: true });
  try {
    await post(client, { threadId, employeeId, content });
  } catch (error) {
    const later = useAppStore.getState().directChats[threadId]?.queuedMessages ?? [];
    updateDirectChat(threadId, employeeId, {
      queuedMessages: [content, ...later],
      awaitingReply: false,
      sendError: errorMessage(error, 'The message could not be sent.'),
    });
  }
}

/** Sends queued messages as their lines become free, until the returned function is called. */
export function deliverQueuedMessages(client: QueryClient): () => void {
  const deliver = () => {
    const { directChats, turns } = useAppStore.getState();
    const threadId = nextDeliverable(directChats, turns);
    if (threadId) void deliverNext(client, threadId);
  };
  deliver();
  return useAppStore.subscribe(deliver);
}

/**
 * Stops the reply in a line. Its last event frees the line. When nothing runs,
 * no event will come, so the line is freed here.
 */
export async function stopDirectReply(threadId: string, employeeId: string): Promise<void> {
  const { updateDirectChat } = useAppStore.getState();
  updateDirectChat(threadId, employeeId, { isStopping: true });
  try {
    const { stopped } = await ipc.chat.stop({ threadId });
    if (stopped && useAppStore.getState().turns[threadId]) return;
    updateDirectChat(threadId, employeeId, {
      isStopping: false,
      awaitingReply: false,
      heldBecause: null,
    });
  } catch (error) {
    updateDirectChat(threadId, employeeId, { isStopping: false });
    throw error;
  }
}
