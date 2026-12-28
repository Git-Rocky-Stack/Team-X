import type { ScheduleItem, Thread, Ticket } from '@team-x/shared-types';

import { notifyBoardQueueReadStateChanged } from './board-queue-read-state-events.js';

/**
 * What belongs in the queue and what in it is unread. The queue panel and the
 * Queue lamp both count with these, so they cannot disagree.
 */

export const QUEUE_STORAGE_PREFIX = 'teamx.boardQueue.v1';
export const MAX_VISIBLE_ITEMS = 12;

const ATTENTION_LABELS = new Set([
  'operator',
  'owner',
  'board',
  'review',
  'needs-review',
  'attention',
  'blocked',
  'approval',
  'human',
  'escalated',
]);

export interface BoardQueueReadState {
  checkedAllBefore: number;
  threads: Record<string, number>;
  tickets: Record<string, number>;
  reminders: Record<string, number>;
}

/** Minimal count-bearing shape — the rich `BoardQueueItem` (with titles and
 * descriptions) in `board-message-queue.tsx` is structurally assignable. */
export interface BoardQueueUnreadItem {
  kind: 'message' | 'ticket' | 'reminder';
  id: string;
  timestamp: number;
}

function emptyQueueState(): BoardQueueReadState {
  return { checkedAllBefore: 0, threads: {}, tickets: {}, reminders: {} };
}

/** Read marks as stored. An older build knew fewer kinds, so any of them can be missing. */
function readMarks(stored: unknown): Record<string, number> {
  return stored && typeof stored === 'object' && !Array.isArray(stored)
    ? (stored as Record<string, number>)
    : {};
}

function queueStorageKey(companyId: string): string {
  return `${QUEUE_STORAGE_PREFIX}.${companyId}`;
}

export function readQueueState(companyId: string | null): BoardQueueReadState {
  if (!companyId || typeof window === 'undefined') return emptyQueueState();

  try {
    const raw = window.localStorage.getItem(queueStorageKey(companyId));
    if (!raw) return emptyQueueState();
    const parsed = JSON.parse(raw) as Partial<BoardQueueReadState>;
    return {
      checkedAllBefore: typeof parsed.checkedAllBefore === 'number' ? parsed.checkedAllBefore : 0,
      threads: readMarks(parsed.threads),
      tickets: readMarks(parsed.tickets),
      reminders: readMarks(parsed.reminders),
    };
  } catch {
    return emptyQueueState();
  }
}

export function writeQueueState(companyId: string | null, state: BoardQueueReadState): void {
  if (!companyId || typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(queueStorageKey(companyId), JSON.stringify(state));
    // Same-document `storage` events never fire (HTML spec), so broadcast the
    // change explicitly for same-window subscribers like the Queue lamp.
    notifyBoardQueueReadStateChanged(companyId);
  } catch {
    // Read state is convenience-only. A storage failure should never block the cockpit.
  }
}

export function parseLabels(labelsJson: string): string[] {
  try {
    const parsed = JSON.parse(labelsJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((label): label is string => typeof label === 'string');
  } catch {
    return [];
  }
}

export function ticketNeedsBoardAttention(ticket: Ticket): boolean {
  if (ticket.status === 'done') return false;
  if (ticket.status === 'blocked' || ticket.priority === 'critical') return true;
  if (ticket.reporterKind !== 'user') return true;

  return parseLabels(ticket.labelsJson).some((label) =>
    ATTENTION_LABELS.has(label.trim().toLowerCase()),
  );
}

export function threadHasBoardAudience(thread: Thread): boolean {
  const hasUser = thread.members.some((member) => member.memberKind === 'user');
  const hasEmployee = thread.members.some((member) => member.memberKind === 'employee');
  return hasUser && hasEmployee && thread.lastMessageAt !== null;
}

export function isItemUnread(item: BoardQueueUnreadItem, state: BoardQueueReadState): boolean {
  // Reading everything reads the reminders on screen, not one that came due unseen.
  if (item.kind === 'reminder') return item.timestamp > (state.reminders[item.id] ?? 0);

  const byKind = item.kind === 'message' ? state.threads[item.id] : state.tickets[item.id];
  const checkedAt = Math.max(state.checkedAllBefore, byKind ?? 0);
  return item.timestamp > checkedAt;
}

export type Reminder = ScheduleItem & { reminderAt: number };

function hasReminder(entry: ScheduleItem): entry is Reminder {
  return entry.status === 'scheduled' && entry.reminderAt !== null;
}

/** Open entries whose reminder has come and was not read. Moved to a later time, it comes again. */
export function dueReminders(
  entries: ScheduleItem[],
  state: BoardQueueReadState,
  now: number,
): Reminder[] {
  return entries
    .filter(hasReminder)
    .filter(
      ({ id, reminderAt }) =>
        reminderAt <= now && isItemUnread({ kind: 'reminder', id, timestamp: reminderAt }, state),
    );
}

/** The time of the first reminder after `now`, or null. */
export function nextReminderAt(entries: ScheduleItem[], now: number): number | null {
  const later = entries.filter(hasReminder).filter(({ reminderAt }) => reminderAt > now);
  return later.length > 0 ? Math.min(...later.map(({ reminderAt }) => reminderAt)) : null;
}

/**
 * Newest first. An old message or ticket makes room for newer ones. A reminder
 * does not: it goes when it is read or its entry is done.
 */
export function orderQueue<T extends { timestamp: number }>(waiting: T[], reminders: T[]): T[] {
  const newestFirst = (a: T, b: T) => b.timestamp - a.timestamp;
  const latest = [...waiting].sort(newestFirst).slice(0, MAX_VISIBLE_ITEMS);
  return [...latest, ...reminders].sort(newestFirst);
}

export function makeBoardUnreadItems(
  threads: Thread[],
  tickets: Ticket[],
  reminders: Reminder[] = [],
): BoardQueueUnreadItem[] {
  const messageItems: BoardQueueUnreadItem[] = threads
    .filter(threadHasBoardAudience)
    .map((thread) => ({
      kind: 'message',
      id: thread.id,
      timestamp: thread.lastMessageAt ?? thread.createdAt,
    }));

  const ticketItems: BoardQueueUnreadItem[] = tickets
    .filter(ticketNeedsBoardAttention)
    .map((ticket) => ({
      kind: 'ticket',
      id: ticket.id,
      timestamp: ticket.updatedAt,
    }));

  const reminderItems: BoardQueueUnreadItem[] = reminders.map(({ id, reminderAt }) => ({
    kind: 'reminder',
    id,
    timestamp: reminderAt,
  }));

  return orderQueue([...messageItems, ...ticketItems], reminderItems);
}
