/**
 * Stores on each employee whether the last turn failed. The red lamp is then
 * still there after a restart, and goes when that employee's next turn starts.
 */

import {
  type WorkFailedPayload,
  type WorkStartedPayload,
  wasWorkStopped,
} from '@team-x/shared-types';

import { GONE_STATUSES } from '../db/repos/employees.js';
import type { EventBus } from '../orchestrator/event-bus.js';

import type { Repositories } from './repositories.js';

export interface EmployeeErrorsDeps {
  bus: Pick<EventBus, 'subscribe'>;
  employeesRepo: Pick<Repositories['employeesRepo'], 'getById' | 'updateStatus'>;
}

export function recordEmployeeErrors({ bus, employeesRepo }: EmployeeErrorsDeps): void {
  function store(employeeId: string, status: 'idle' | 'error'): void {
    const employee = employeesRepo.getById(employeeId);
    if (!employee || GONE_STATUSES.includes(employee.status)) return;
    if (employee.status !== status) employeesRepo.updateStatus(employeeId, status);
  }

  bus.subscribe((event) => {
    if (event.type === 'work.started') {
      store((event.payload as WorkStartedPayload).employeeId, 'idle');
    } else if (event.type === 'work.failed') {
      const failure = event.payload as WorkFailedPayload;
      if (!failure.heldBack && !wasWorkStopped(failure)) store(failure.employeeId, 'error');
    }
  });
}
