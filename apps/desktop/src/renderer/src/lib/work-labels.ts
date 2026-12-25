import type {
  GoalStatus,
  ProjectPriority,
  ProjectStatus,
  TicketPriority,
  TicketStatus,
} from '@team-x/shared-types';

import type { LampTone } from '@/components/console/index.js';

export interface WorkLabel<T extends string> {
  value: T;
  label: string;
  tone: LampTone;
}

/** Board order, words and lamp tones for everything that moves through a status. */
export const TICKET_STATUSES: readonly WorkLabel<TicketStatus>[] = [
  { value: 'open', label: 'Open', tone: 'off' },
  { value: 'in-progress', label: 'In progress', tone: 'live' },
  { value: 'blocked', label: 'Blocked', tone: 'hold' },
  { value: 'done', label: 'Done', tone: 'go' },
];

export const PROJECT_STATUSES: readonly WorkLabel<ProjectStatus>[] = [
  { value: 'planning', label: 'Planning', tone: 'off' },
  { value: 'active', label: 'Active', tone: 'live' },
  { value: 'completed', label: 'Completed', tone: 'go' },
  { value: 'archived', label: 'Archived', tone: 'off' },
];

export const GOAL_STATUSES: readonly WorkLabel<GoalStatus>[] = [
  { value: 'active', label: 'Active', tone: 'live' },
  { value: 'achieved', label: 'Achieved', tone: 'go' },
  { value: 'abandoned', label: 'Abandoned', tone: 'off' },
];

/** Tickets, projects and schedule items share one priority scale. */
export const PRIORITIES: readonly WorkLabel<TicketPriority & ProjectPriority>[] = [
  { value: 'low', label: 'Low', tone: 'off' },
  { value: 'medium', label: 'Medium', tone: 'off' },
  { value: 'high', label: 'High', tone: 'hold' },
  { value: 'critical', label: 'Critical', tone: 'fault' },
];

/** Row for a stored value; a value this build does not know shows as itself, unlit. */
export function workLabel<T extends string>(
  table: readonly WorkLabel<T>[],
  value: string,
): { label: string; tone: LampTone } {
  return table.find((entry) => entry.value === value) ?? { label: value, tone: 'off' };
}

/** Low and medium are the normal case, so cards leave their lamp out. */
export function isRaisedPriority(value: string): boolean {
  return workLabel(PRIORITIES, value).tone !== 'off';
}
