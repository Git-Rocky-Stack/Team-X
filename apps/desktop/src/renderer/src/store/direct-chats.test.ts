import type { DashboardEvent } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  type DirectChats,
  applyChatEvent,
  enqueueMessage,
  nextDeliverable,
  updateChat,
} from './direct-chats.js';

const queued = (...messages: string[]) =>
  messages.reduce<DirectChats>(
    (chats, message) => enqueueMessage(chats, 'thread-1', 'emp-1', message),
    {},
  );

const event = (type: string, threadId = 'thread-1') =>
  ({ type, payload: { threadId, message: 'Paused.' } }) as unknown as DashboardEvent;

describe('direct lines', () => {
  it('keeps queued messages in the order they were written, for each thread', () => {
    const chats = enqueueMessage(queued('first', 'second'), 'thread-2', 'emp-2', 'other');
    expect(chats['thread-1']?.queuedMessages).toEqual(['first', 'second']);
    expect(chats['thread-2']?.queuedMessages).toEqual(['other']);
  });

  it('tracks a stop and a pending reply apart from the queue', () => {
    const chats = updateChat({}, 'thread-1', 'emp-1', { isStopping: true, awaitingReply: true });
    expect(chats['thread-1']).toMatchObject({
      queuedMessages: [],
      isStopping: true,
      awaitingReply: true,
    });
  });

  it('forgets a line with nothing left under way', () => {
    const chats = updateChat({}, 'thread-1', 'emp-1', { awaitingReply: true });
    expect(applyChatEvent(chats, event('work.completed'))).toEqual({});
  });

  it('follows only the turn in its own thread', () => {
    const chats = updateChat({}, 'thread-1', 'emp-1', { awaitingReply: true });
    expect(applyChatEvent(chats, event('work.completed', 'thread-ticket'))).toBe(chats);
  });
});

describe('nextDeliverable', () => {
  const turn = { employeeId: 'emp-1', text: '', messageId: null };

  it('is the thread with something queued and nothing in its way', () => {
    expect(nextDeliverable({}, {})).toBeNull();
    expect(nextDeliverable(queued('first'), {})).toBe('thread-1');
    expect(nextDeliverable(queued('first'), { 'thread-ticket': turn })).toBe('thread-1');
    expect(nextDeliverable(queued('first'), { 'thread-1': turn })).toBeNull();
  });

  it.each([{ awaitingReply: true }, { isStopping: true }, { sendError: 'Locked.' }])(
    'waits while %o',
    (change) => {
      const chats = updateChat(queued('first'), 'thread-1', 'emp-1', change);
      expect(nextDeliverable(chats, {})).toBeNull();
    },
  );

  it('tries again after a failure once the user writes something', () => {
    const failed = updateChat(queued('first'), 'thread-1', 'emp-1', { sendError: 'Locked.' });
    const chats = enqueueMessage(failed, 'thread-1', 'emp-1', 'second');
    expect(nextDeliverable(chats, {})).toBe('thread-1');
    expect(chats['thread-1']?.queuedMessages).toEqual(['first', 'second']);
  });
});
