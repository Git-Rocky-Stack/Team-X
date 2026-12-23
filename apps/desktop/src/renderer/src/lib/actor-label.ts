import type { Employee } from '@team-x/shared-types';

/** The person at the console. Team-X has one, and keeps no display name for them. */
export const OPERATOR_LABEL = 'You';

/** The app itself: its scheduler, orchestrator and other services. */
export const SYSTEM_LABEL = 'Team-X';

/**
 * Names whoever caused an event or wrote a message. `fallback` stands in for an
 * employee who is not in `employees`; by default that is the raw id, so an
 * audit row stays traceable.
 */
export function actorLabel(
  actor: { id: string; kind: string },
  employees: readonly Pick<Employee, 'id' | 'name'>[],
  fallback: string = actor.id,
): string {
  if (actor.kind === 'user') return OPERATOR_LABEL;
  if (actor.kind === 'system' || actor.kind === 'orchestrator') return SYSTEM_LABEL;
  return employees.find((employee) => employee.id === actor.id)?.name ?? fallback;
}
