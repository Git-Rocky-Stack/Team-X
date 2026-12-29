import type { ScheduleItem } from '@team-x/shared-types';
import { useEffect, useMemo, useState } from 'react';

import { type BoardQueueReadState, dueReminders, nextReminderAt } from './board-queue-unread.js';

import { useScheduleItems } from '@/hooks/use-schedule.js';

/**
 * A timer stands still while the computer sleeps, so the clock is read again at
 * least this often: a reminder from that time then shows soon after waking.
 */
const LONGEST_WAIT_MS = 60_000;

const NO_ENTRIES: ScheduleItem[] = [];

/** The reminders that wait to be read. A new one joins at its own time, without a reload. */
export function useDueReminders(companyId: string | null, readState: BoardQueueReadState) {
  const { data: entries = NO_ENTRIES, refetch } = useScheduleItems(companyId);
  const [now, setNow] = useState(() => Date.now());

  // biome-ignore lint/correctness/useExhaustiveDependencies: the clock may have been set back since the last look
  useEffect(() => setNow(Date.now()), [entries]);

  useEffect(() => {
    const next = nextReminderAt(entries, now);
    if (next === null) return;
    const wait = Math.min(Math.max(next - Date.now(), 0), LONGEST_WAIT_MS);
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [entries, now]);

  const reminders = useMemo(() => dueReminders(entries, readState, now), [entries, readState, now]);
  return { reminders, refetch };
}
