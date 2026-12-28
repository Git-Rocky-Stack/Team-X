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

export const CEO_ROLE_ID = 'chief-executive-officer';

/**
 * The CEO runs shell commands wherever the workspace lets others do so, although
 * the role itself says no. Denying this for a workspace takes the shell away from
 * its CEO on every level. It limits nobody else.
 */
export const CEO_SHELL_CAPABILITY = 'shell.ceo';
