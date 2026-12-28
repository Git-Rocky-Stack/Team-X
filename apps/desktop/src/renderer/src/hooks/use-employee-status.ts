import type { Employee, EmployeeStatus } from '@team-x/shared-types';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useTickets } from './use-tickets.js';

import { currentStatus } from '@/lib/employee-labels.js';
import { useAppStore } from '@/store/app-store.js';

/** Says what an employee of the open workspace is doing now, for every list that shows it. */
export function useEmployeeStatus(): (employee: Employee) => EmployeeStatus {
  // Only who is at work: the live state itself changes with every piece of a reply.
  const working = useAppStore(
    useShallow(({ employeeLive }) =>
      Object.keys(employeeLive).filter((id) => employeeLive[id]?.status === 'thinking'),
    ),
  );
  const { data: tickets } = useTickets(useAppStore((s) => s.companyId));
  const blocked = useMemo(
    () =>
      new Set(
        tickets?.filter(({ status }) => status === 'blocked').map(({ assigneeId }) => assigneeId),
      ),
    [tickets],
  );
  return (employee) =>
    currentStatus(employee, working.includes(employee.id), blocked.has(employee.id));
}
