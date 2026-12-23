import type { ScheduleItem, ScheduleItemKind, ScheduleItemSourceKind } from '@team-x/shared-types';

export const SCHEDULE_KINDS: readonly { value: ScheduleItemKind; label: string }[] = [
  { value: 'task', label: 'Task' },
  { value: 'deadline', label: 'Deadline' },
  { value: 'milestone', label: 'Milestone' },
  { value: 'reminder', label: 'Reminder' },
];

const DERIVED_LABEL: Record<Exclude<ScheduleItemSourceKind, 'manual'>, string> = {
  ticket_due: 'Ticket due',
  project_target: 'Project target',
  goal_target: 'Goal target',
};

/** What kind of entry this is, or what it was derived from. */
export function entryLabel(item: Pick<ScheduleItem, 'sourceKind' | 'kind'>): string {
  if (item.sourceKind !== 'manual') return DERIVED_LABEL[item.sourceKind];
  return SCHEDULE_KINDS.find((kind) => kind.value === item.kind)?.label ?? 'Scheduled';
}

/** A due or target date is a whole day, so it carries no clock time. */
export function isWholeDay(item: Pick<ScheduleItem, 'sourceKind'>): boolean {
  return item.sourceKind !== 'manual';
}

export function startOfDay(value: number): number {
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Calendar arithmetic, not milliseconds: a day is 23 or 25 hours when clocks change. */
export function addDays(value: number, days: number): number {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** Midnight on the Sunday of that week. */
export function startOfWeek(value: number): number {
  const day = startOfDay(value);
  return addDays(day, -new Date(day).getDay());
}

/** Still open, and its day has passed. Something due earlier today is not overdue yet. */
export function isOverdue(item: Pick<ScheduleItem, 'status' | 'startsAt'>, now: number): boolean {
  return item.status === 'scheduled' && item.startsAt < startOfDay(now);
}

export interface ScheduleDay {
  start: number;
  isToday: boolean;
  items: ScheduleItem[];
}

export interface ScheduleWeek {
  days: ScheduleDay[];
  /** Open items from before this week. Overdue ones inside it show on their own day. */
  overdue: ScheduleItem[];
  /** Open items after the week on screen. */
  later: ScheduleItem[];
}

/** Sorts a company's items into the week on screen, what it missed and what follows. */
export function planWeek(
  items: readonly ScheduleItem[],
  weekStart: number,
  now: number,
): ScheduleWeek {
  const visible = items
    .filter((item) => item.status !== 'cancelled')
    .sort((a, b) => a.startsAt - b.startsAt || a.title.localeCompare(b.title));
  const weekEnd = addDays(weekStart, 7);
  const today = startOfDay(now);

  return {
    days: Array.from({ length: 7 }, (_, index) => {
      const start = addDays(weekStart, index);
      const end = addDays(weekStart, index + 1);
      return {
        start,
        isToday: start === today,
        items: visible.filter((item) => item.startsAt >= start && item.startsAt < end),
      };
    }),
    overdue: visible.filter((item) => isOverdue(item, now) && item.startsAt < weekStart),
    later: visible.filter((item) => item.status === 'scheduled' && item.startsAt >= weekEnd),
  };
}
