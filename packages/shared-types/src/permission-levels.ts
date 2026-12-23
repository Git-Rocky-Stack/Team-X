import type { AuthorityResourceKind } from './entities.js';

export interface PermissionLevelGrant {
  resourceKind: AuthorityResourceKind;
  resourceId: string;
}

/** What the Safe level allows, and so all an imported workspace starts with. */
export const SAFE_LEVEL_GRANTS: readonly PermissionLevelGrant[] = [
  { resourceKind: 'capability', resourceId: 'filesystem.read' },
  { resourceKind: 'capability', resourceId: 'vault.search' },
  { resourceKind: 'path', resourceId: '{{documents}}' },
];
