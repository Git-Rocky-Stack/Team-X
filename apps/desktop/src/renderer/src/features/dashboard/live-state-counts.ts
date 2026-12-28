/**
 * Roster-scoped live-state counts for the Mission Control dashboard.
 *
 * The store's `employeeLive` map is global, keyed only by employee id, and is
 * NOT cleared when the operator switches workspaces (`setCompanyId`). Counting
 * directly off `Object.values(employeeLive)` therefore lets a live run in
 * workspace A pollute workspace B's Stream/Floor telemetry — inflating the
 * "thinking" count, driving the idle count negative, and pushing the
 * concurrency VU meter past its 0–1 domain.
 *
 * These helpers derive every count from the *active roster* (the `employees`
 * prop) so cross-workspace live state can never leak into the displayed
 * figures.
 */

import type { Employee, EmployeeStatus } from '@team-x/shared-types';

import { plural } from '@/lib/format.js';
import type { EmployeeLiveState } from '@/store/app-store.js';
import type { Turns } from '@/store/turns.js';

/** Number of the given employees whose live state is currently `thinking`. */
export function countThinking(
  employees: Employee[],
  employeeLive: Record<string, EmployeeLiveState>,
): number {
  return employees.filter((employee) => employeeLive[employee.id]?.status === 'thinking').length;
}

const STATUS_WORDS = [
  ['thinking', 'working'],
  ['error', 'with an error'],
  ['blocked', 'blocked'],
  ['idle', 'idle'],
] as const;

/** What the roster is doing, for example "1 employee working, 1 blocked, 3 idle." */
export function describeStatuses(statuses: readonly EmployeeStatus[]): string {
  const counts = STATUS_WORDS.map(([status, words]) => ({
    count: statuses.filter((candidate) => candidate === status).length,
    words,
  })).filter(({ count }) => count > 0);
  const [first, ...others] = counts;
  if (!first || first.words === 'idle') return 'Everyone is idle.';
  return `${[
    `${plural(first.count, 'employee')} ${first.words}`,
    ...others.map(({ count, words }) => `${count} ${words}`),
  ].join(', ')}.`;
}

/** Turns the given employees are on right now. One person can have several. */
export function countRuns(employees: Employee[], turns: Turns): number {
  const roster = new Set(employees.map((employee) => employee.id));
  return Object.values(turns).filter((turn) => roster.has(turn.employeeId)).length;
}
