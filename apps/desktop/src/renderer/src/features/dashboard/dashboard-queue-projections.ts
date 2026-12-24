import type { Employee, EmployeeStatus, Ticket } from '@team-x/shared-types';

import type { EmployeeLiveState } from '../../store/app-store.js';

export interface DashboardQueueCounts {
  open: number;
  inProgress: number;
  blocked: number;
  done: number;
}

export interface DashboardQueueRow {
  employeeId: string;
  name: string;
  title: string;
  level: string;
  liveStatus: EmployeeStatus;
  liveActivity: string | null;
  queuePressure: number;
  counts: DashboardQueueCounts;
}

export interface DashboardQueueSummary extends DashboardQueueCounts {
  employeesWithWork: number;
  activeEmployees: number;
  totalPressure: number;
  /** Tickets to do that nobody on the team has: never assigned, or left by someone who is gone. */
  unassigned: number;
}

function emptyCounts(): DashboardQueueCounts {
  return { open: 0, inProgress: 0, blocked: 0, done: 0 };
}

function countTicket(counts: DashboardQueueCounts, { status }: Ticket): void {
  switch (status) {
    case 'open':
      counts.open += 1;
      break;
    case 'in-progress':
      counts.inProgress += 1;
      break;
    case 'blocked':
      counts.blocked += 1;
      break;
    case 'done':
      counts.done += 1;
      break;
  }
}

function resolveLiveStatus(
  employee: Employee,
  live: EmployeeLiveState | undefined,
): DashboardQueueRow['liveStatus'] {
  if (employee.status === 'blocked' || employee.status === 'error') {
    return employee.status;
  }
  return live?.status ?? employee.status;
}

function queuePressure(counts: DashboardQueueCounts): number {
  return counts.open + counts.inProgress + counts.blocked;
}

function queueSortScore(row: DashboardQueueRow): number {
  return row.counts.blocked * 4 + row.counts.inProgress * 3 + row.counts.open * 2 + row.counts.done;
}

export function projectDashboardQueueRows(
  employees: readonly Employee[],
  tickets: readonly Ticket[],
  employeeLive: Readonly<Record<string, EmployeeLiveState>>,
): DashboardQueueRow[] {
  const countsByEmployee = new Map<string, DashboardQueueCounts>();

  for (const ticket of tickets) {
    if (!ticket.assigneeId) continue;
    const current = countsByEmployee.get(ticket.assigneeId) ?? emptyCounts();
    countTicket(current, ticket);
    countsByEmployee.set(ticket.assigneeId, current);
  }

  return [...employees]
    .map((employee) => {
      const counts = countsByEmployee.get(employee.id) ?? emptyCounts();
      const live = employeeLive[employee.id];
      return {
        employeeId: employee.id,
        name: employee.name,
        title: employee.title,
        level: employee.level,
        liveStatus: resolveLiveStatus(employee, live),
        liveActivity: live?.currentStream?.trim() ? live.currentStream.slice(-140) : null,
        queuePressure: queuePressure(counts),
        counts,
      };
    })
    .sort((a, b) => {
      const scoreDiff = queueSortScore(b) - queueSortScore(a);
      if (scoreDiff !== 0) return scoreDiff;
      if (a.liveStatus !== b.liveStatus) {
        if (a.liveStatus === 'thinking') return -1;
        if (b.liveStatus === 'thinking') return 1;
        if (a.liveStatus === 'blocked' || a.liveStatus === 'error') return -1;
        if (b.liveStatus === 'blocked' || b.liveStatus === 'error') return 1;
      }
      return a.name.localeCompare(b.name);
    });
}

/** The totals of the workspace. They count its tickets, because a ticket need not be in any queue. */
export function summarizeDashboardQueues(
  rows: readonly DashboardQueueRow[],
  tickets: readonly Ticket[],
): DashboardQueueSummary {
  const counts = emptyCounts();
  for (const ticket of tickets) countTicket(counts, ticket);
  const totalPressure = queuePressure(counts);
  const assigned = rows.reduce((sum, row) => sum + row.queuePressure, 0);
  return {
    ...counts,
    employeesWithWork: rows.filter((row) => row.queuePressure > 0).length,
    activeEmployees: rows.filter((row) => row.liveStatus === 'thinking').length,
    totalPressure,
    unassigned: totalPressure - assigned,
  };
}
