import type {
  Routine,
  RoutineSchedule,
  RoutineTicketWorkConfig,
  RoutineTriggerKind,
  TicketPriority,
} from '@team-x/shared-types';

import { plural } from '@/lib/format.js';

/** Sunday first, matching the `dayOfWeek` a weekly schedule stores. */
export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export interface RoutineDraft {
  name: string;
  triggerKind: RoutineTriggerKind;
  intervalMinutes: string;
  timeOfDay: string;
  dayOfWeek: string;
  ticketTitle: string;
  ticketDescription: string;
  assigneeId: string;
  priority: TicketPriority;
  /** Comma separated, as typed. */
  labels: string;
}

export const EMPTY_ROUTINE: RoutineDraft = {
  name: '',
  triggerKind: 'daily',
  intervalMinutes: '60',
  timeOfDay: '09:00',
  dayOfWeek: '1',
  ticketTitle: '',
  ticketDescription: '',
  assigneeId: '',
  priority: 'medium',
  labels: 'routine',
};

export function draftFromRoutine({ name, schedule, workConfig }: Routine): RoutineDraft {
  return {
    name,
    triggerKind: schedule.triggerKind,
    intervalMinutes:
      schedule.triggerKind === 'interval'
        ? String(schedule.intervalMinutes)
        : EMPTY_ROUTINE.intervalMinutes,
    timeOfDay: schedule.triggerKind === 'interval' ? EMPTY_ROUTINE.timeOfDay : schedule.timeOfDay,
    dayOfWeek:
      schedule.triggerKind === 'weekly' ? String(schedule.dayOfWeek) : EMPTY_ROUTINE.dayOfWeek,
    ticketTitle: workConfig.title,
    ticketDescription: workConfig.description,
    assigneeId: workConfig.assigneeId ?? '',
    priority: workConfig.priority,
    labels: workConfig.labels.join(', '),
  };
}

export function isRoutineDraftValid(draft: RoutineDraft): boolean {
  const minutes = Number(draft.intervalMinutes);
  return (
    draft.name.trim() !== '' &&
    draft.ticketTitle.trim() !== '' &&
    (draft.triggerKind === 'interval'
      ? Number.isInteger(minutes) && minutes >= 1
      : draft.timeOfDay !== '')
  );
}

export function buildSchedule(draft: RoutineDraft): RoutineSchedule {
  switch (draft.triggerKind) {
    case 'interval':
      return { triggerKind: 'interval', intervalMinutes: Number(draft.intervalMinutes) };
    case 'daily':
      return { triggerKind: 'daily', timeOfDay: draft.timeOfDay };
    case 'weekly':
      return {
        triggerKind: 'weekly',
        dayOfWeek: Number(draft.dayOfWeek),
        timeOfDay: draft.timeOfDay,
      };
  }
}

export function buildWorkConfig(draft: RoutineDraft): RoutineTicketWorkConfig {
  return {
    title: draft.ticketTitle.trim(),
    description: draft.ticketDescription.trim(),
    assigneeId: draft.assigneeId || null,
    priority: draft.priority,
    labels: draft.labels
      .split(',')
      .map((label) => label.trim())
      .filter((label) => label !== ''),
  };
}

/** `Every 12 hours`, `Every day at 09:00`, `Mondays at 09:00`. */
export function formatSchedule(schedule: RoutineSchedule): string {
  if (schedule.triggerKind === 'interval') {
    const minutes = schedule.intervalMinutes;
    if (minutes === 60) return 'Every hour';
    return `Every ${minutes % 60 === 0 ? plural(minutes / 60, 'hour') : plural(minutes, 'minute')}`;
  }
  if (schedule.triggerKind === 'daily') return `Every day at ${schedule.timeOfDay}`;
  return `${WEEKDAYS[schedule.dayOfWeek] ?? 'Day'}s at ${schedule.timeOfDay}`;
}
