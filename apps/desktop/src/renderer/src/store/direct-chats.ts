import type { DashboardEvent, WorkQueuedPayload } from '@team-x/shared-types';

import type { Turns } from './turns.js';

/** What the user has under way in one thread with an employee. */
export interface DirectChat {
  employeeId: string;
  /** Written while a reply was on its way, oldest first. */
  queuedMessages: readonly string[];
  /** A message was sent and its reply has not started. */
  awaitingReply: boolean;
  isStopping: boolean;
  /** Why the main process has not started the reply yet, in its words. */
  heldBecause: string | null;
  /** Why a queued message could not be sent. It is back in the queue, which waits for the user. */
  sendError: string | null;
}

/** By thread, never by employee: they may be working in other threads as well. */
export type DirectChats = Readonly<Record<string, DirectChat>>;

type Change = Partial<Omit<DirectChat, 'employeeId'>>;

const SETTLED = { awaitingReply: false, isStopping: false, heldBecause: null };

function isAtRest(chat: DirectChat): boolean {
  return (
    chat.queuedMessages.length === 0 &&
    !chat.awaitingReply &&
    !chat.isStopping &&
    chat.sendError === null
  );
}

/** Changes one line. A line with nothing left under way is forgotten. */
export function updateChat(
  chats: DirectChats,
  threadId: string,
  employeeId: string,
  change: Change,
): DirectChats {
  const before = chats[threadId] ?? { queuedMessages: [], sendError: null, ...SETTLED };
  const next = { ...before, ...change, employeeId };
  const { [threadId]: _changed, ...others } = chats;
  return isAtRest(next) ? others : { ...others, [threadId]: next };
}

export function enqueueMessage(
  chats: DirectChats,
  threadId: string,
  employeeId: string,
  content: string,
): DirectChats {
  const queuedMessages = [...(chats[threadId]?.queuedMessages ?? []), content];
  // Writing again is also how the user asks for a held queue to be tried once more.
  return updateChat(chats, threadId, employeeId, { queuedMessages, sendError: null });
}

/** The first thread whose next queued message can go out now. */
export function nextDeliverable(chats: DirectChats, turns: Turns): string | null {
  const ready = Object.entries(chats).find(
    ([threadId, chat]) =>
      chat.queuedMessages.length > 0 &&
      !chat.awaitingReply &&
      !chat.isStopping &&
      chat.sendError === null &&
      !turns[threadId],
  );
  return ready?.[0] ?? null;
}

/** Follows the reply in each line, whether or not its drawer is open. */
export function applyChatEvent(chats: DirectChats, event: DashboardEvent): DirectChats {
  const { threadId, message } = (event.payload ?? {}) as Partial<WorkQueuedPayload>;
  const chat = threadId ? chats[threadId] : undefined;
  if (!threadId || !chat) return chats;
  switch (event.type) {
    case 'work.queued':
      return updateChat(chats, threadId, chat.employeeId, { heldBecause: message ?? null });
    case 'work.started':
      return updateChat(chats, threadId, chat.employeeId, {
        awaitingReply: false,
        heldBecause: null,
      });
    case 'work.completed':
    case 'work.failed':
      return updateChat(chats, threadId, chat.employeeId, SETTLED);
    default:
      return chats;
  }
}
