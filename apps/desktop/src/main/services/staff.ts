import { FIRED_STATUS } from '../db/repos/employees.js';

/** Whether this employee can be given work. A fired person's row stays, so history can name them. */
export function isStaff(employee: { status: string }): boolean {
  return employee.status !== FIRED_STATUS && employee.status !== 'archived';
}

/** Looks an employee up to give them work: somebody who no longer works here is not found. */
export function findStaff<T extends { status: string }>(
  employees: { getById(id: string): T | null },
  id: string,
): T | null {
  const employee = employees.getById(id);
  return employee && isStaff(employee) ? employee : null;
}
