import type { Employee, IpcCommandHistoryEntry } from '@team-x/shared-types';

import { OPERATOR_LABEL } from '@/lib/actor-label.js';

/** Newest first, whatever order the rows arrive in. */
export function sortByNewestFirst(
  rows: readonly IpcCommandHistoryEntry[],
): IpcCommandHistoryEntry[] {
  return [...rows].sort((a, b) => (a.executedAt < b.executedAt ? 1 : -1));
}

/** Trims text to `maxChars`, ending in an ellipsis when it was cut. */
export function truncateText(text: string | undefined, maxChars = 80): string {
  const s = text?.trim() ?? '';
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(0, maxChars - 1))}…`;
}

/**
 * Label for a command's actor. CommandService records palette commands as
 * `user` (the operator) and Copilot insight actions as `copilot`; any other
 * id is an employee, named from the list, or left raw so the row stays
 * traceable.
 */
export function commandActorLabel(
  actorId: string,
  employees: ReadonlyArray<Pick<Employee, 'id' | 'name'>>,
): string {
  if (actorId === 'user') return OPERATOR_LABEL;
  if (actorId === 'copilot') return 'Copilot';
  return employees.find((e) => e.id === actorId)?.name ?? actorId;
}
