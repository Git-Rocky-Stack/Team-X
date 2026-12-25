import type { QueryClient } from '@tanstack/react-query';
import { AUTO_THREAD_ID } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';
import { useAppStore } from '@/store/app-store.js';

interface DirectMessage {
  /** Null while the line is still being opened. The main process then finds its thread. */
  threadId: string | null;
  employeeId: string;
  content: string;
}

/**
 * Hands a message to the main process. That keeps it, and has it answered once
 * the replies before it are finished, whether or not this window is still open.
 */
export async function sendDirectMessage(
  client: QueryClient,
  { threadId, employeeId, content }: DirectMessage,
) {
  useAppStore.getState().clearEmployeeFailure(employeeId);
  const sent = await ipc.chat.send({ threadId: threadId ?? AUTO_THREAD_ID, employeeId, content });
  void client.invalidateQueries({ queryKey: ['chat', sent.threadId] });
  await client.invalidateQueries({ queryKey: ['chat-waiting', sent.threadId] });
  return sent;
}

/**
 * Stops the reply in a thread, or gives up what waits in it. The last event of a
 * reply says that it has ended. For what only waited no event will come.
 */
export async function stopDirectReply(client: QueryClient, threadId: string): Promise<void> {
  const { setThreadStopping } = useAppStore.getState();
  setThreadStopping(threadId, true);
  try {
    const { isEnding } = await ipc.chat.stop({ threadId });
    if (!isEnding) setThreadStopping(threadId, false);
    await client.invalidateQueries({ queryKey: ['chat-waiting', threadId] });
  } catch (error) {
    setThreadStopping(threadId, false);
    throw error;
  }
}
