import type { RunCheckpoint } from '@team-x/shared-types';

export function checkpointLabel(kind: RunCheckpoint['checkpointKind']): string {
  if (kind === 'approval-blocked') return 'Approval blocked';
  if (kind === 'budget-blocked') return 'Budget blocked';
  if (kind === 'routine-completed') return 'Routine completed';
  return kind;
}
