import { type Employee, type EmployeeStatus, normalizeLevel } from '@team-x/shared-types';

import type { LampTone } from '@/components/console/index.js';

export interface EmployeeStatusReadout {
  /** Spoken state, used in accessible names. */
  word: string;
  /** Stencil lamp for the state. */
  lamp: { label: string; tone: LampTone };
  /** Idle is the resting state: lists leave its lamp out rather than repeat it on every row. */
  idle: boolean;
}

/** One vocabulary for what an employee is doing, shared by every list that shows it. */
export function employeeStatus(status: EmployeeStatus): EmployeeStatusReadout {
  switch (status) {
    case 'thinking':
      return { word: 'Thinking', lamp: { label: 'Working', tone: 'live' }, idle: false };
    case 'blocked':
      return { word: 'Blocked', lamp: { label: 'Blocked', tone: 'hold' }, idle: false };
    case 'error':
      return { word: 'Error', lamp: { label: 'Error', tone: 'fault' }, idle: false };
    case 'fired':
      return { word: 'Fired', lamp: { label: 'Fired', tone: 'off' }, idle: false };
    default:
      return { word: 'Idle', lamp: { label: 'Idle', tone: 'off' }, idle: true };
  }
}

/**
 * What shows when several are true: being at work, then a last turn that failed,
 * then a blocked ticket. Only the error is stored. The other two are read from
 * the turn and the tickets, which know when they end.
 */
export function currentStatus(
  employee: Pick<Employee, 'status'>,
  isWorking: boolean,
  hasBlockedTicket: boolean,
): EmployeeStatus {
  if (employee.status === 'fired') return 'fired';
  if (isWorking) return 'thinking';
  if (employee.status === 'error') return 'error';
  return hasBlockedTicket ? 'blocked' : 'idle';
}

/** Seniority bands, most senior first. */
const EMPLOYEE_LEVELS = [
  { value: 'officer', label: 'Officers' },
  { value: 'senior-management', label: 'Senior management' },
  { value: 'management', label: 'Management' },
  { value: 'supervisor', label: 'Supervisors' },
  { value: 'lead', label: 'Leads' },
  { value: 'ic', label: 'Individual contributors' },
] as const;

const OTHER_LEVEL = 'Other';

/** Band an employee belongs to; role packs spell some levels with underscores. */
export function employeeLevelLabel(level: string): string {
  const normalized: string = normalizeLevel(level);
  return EMPLOYEE_LEVELS.find((entry) => entry.value === normalized)?.label ?? OTHER_LEVEL;
}

/** Employees grouped by band in seniority order. Unknown levels land in a last `Other` group. */
export function groupByLevel<T extends { level: string }>(
  employees: readonly T[],
): { label: string; members: T[] }[] {
  return [...EMPLOYEE_LEVELS.map((entry) => entry.label), OTHER_LEVEL]
    .map((label) => ({
      label,
      members: employees.filter((employee) => employeeLevelLabel(employee.level) === label),
    }))
    .filter((group) => group.members.length > 0);
}
