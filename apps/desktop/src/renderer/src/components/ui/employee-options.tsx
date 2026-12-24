import type { Employee } from '@team-x/shared-types';

interface EmployeeOptionsProps {
  employees: readonly Employee[];
  /** The id the select has now. */
  chosenId: string | null;
  /** The people who left too, to name the one who is still chosen. */
  everyone?: readonly Employee[];
}

/**
 * The people a select offers. Someone who left stays visible where they are
 * still chosen: without an option of their own, the browser would show the first
 * person in the list instead.
 */
export function EmployeeOptions({ employees, chosenId, everyone = [] }: EmployeeOptionsProps) {
  const hasLeft = Boolean(chosenId) && !employees.some(({ id }) => id === chosenId);
  const former = hasLeft ? everyone.find(({ id }) => id === chosenId) : undefined;
  return (
    <>
      {hasLeft ? (
        <option value={chosenId ?? ''} disabled>
          {former ? `${former.name}, former employee` : 'Former employee'}
        </option>
      ) : null}
      {employees.map((employee) => (
        <option key={employee.id} value={employee.id}>
          {employee.name}, {employee.title}
        </option>
      ))}
    </>
  );
}
