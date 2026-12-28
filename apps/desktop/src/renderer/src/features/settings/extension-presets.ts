import {
  type AuthorityGrant,
  CEO_SHELL_CAPABILITY,
  type PermissionLevelGrant,
  SAFE_LEVEL_GRANTS,
} from '@team-x/shared-types';

export type ExtensionPreset = 'safe' | 'standard' | 'advanced';

const capability = (resourceId: string): PermissionLevelGrant => ({
  resourceKind: 'capability',
  resourceId,
});
const folder = (resourceId: string): PermissionLevelGrant => ({ resourceKind: 'path', resourceId });

export const EXTENSION_PRESETS: Record<
  ExtensionPreset,
  { label: string; hint: string; grants: readonly PermissionLevelGrant[] }
> = {
  safe: {
    label: 'Safe',
    hint: 'Reads Documents and searches the vault. No shell, no writing.',
    grants: SAFE_LEVEL_GRANTS,
  },
  standard: {
    label: 'Standard',
    hint: 'Reads and writes in Documents, Desktop and Downloads, and runs shell commands.',
    grants: [
      capability('filesystem.read'),
      capability('filesystem.write'),
      capability('shell'),
      capability('vault.search'),
      folder('{{documents}}'),
      folder('{{desktop}}'),
      folder('{{downloads}}'),
    ],
  },
  advanced: {
    label: 'Advanced',
    hint: 'Every tool, in any folder until you allow one below. After that, only in those.',
    grants: [capability('*')],
  },
};

/** No preset but Advanced includes it, so that is a choice of its own. */
const WEB_PAGES = capability('network');
/** The CEO has the shell unless this is denied. */
const CEO_SHELL = capability(CEO_SHELL_CAPABILITY);

const key = (grant: PermissionLevelGrant) => `${grant.resourceKind}:${grant.resourceId}`;

const PRESET_KEYS = new Set(
  Object.values(EXTENSION_PRESETS).flatMap(({ grants }) => grants.map(key)),
);

/** Workspace-wide permissions a preset could have put there. Anything else is the operator's own. */
function presetGrants(grants: readonly AuthorityGrant[]): AuthorityGrant[] {
  return grants.filter(
    (grant) =>
      grant.scopeKind === 'company' && grant.permission === 'allow' && PRESET_KEYS.has(key(grant)),
  );
}

/** The preset these permissions add up to, or null when they match none. */
export function activePreset(grants: readonly AuthorityGrant[]): ExtensionPreset | null {
  const held = new Set(presetGrants(grants).map(key));
  const match = (Object.keys(EXTENSION_PRESETS) as ExtensionPreset[]).find((preset) => {
    const wanted = EXTENSION_PRESETS[preset].grants;
    return wanted.length === held.size && wanted.every((grant) => held.has(key(grant)));
  });
  return match ?? null;
}

interface GrantChanges {
  /** Ids of the permissions to take away. */
  remove: string[];
  add: Array<PermissionLevelGrant & { permission: 'allow' | 'deny' }>;
}

const allow = (grant: PermissionLevelGrant) => ({ ...grant, permission: 'allow' as const });

/** What to remove and add so that exactly `preset` is in force. The rest is left alone. */
export function presetChanges(
  grants: readonly AuthorityGrant[],
  preset: ExtensionPreset,
): GrantChanges {
  const wanted = new Map(EXTENSION_PRESETS[preset].grants.map((grant) => [key(grant), grant]));
  const remove: string[] = [];
  for (const grant of presetGrants(grants)) {
    // The first copy of a wanted grant stays; later copies are duplicates.
    if (!wanted.delete(key(grant))) remove.push(grant.id);
  }
  return { remove, add: [...wanted.values()].map(allow) };
}

/** Permissions for the whole workspace that let its employees open web pages. */
export function webPageGrants(grants: readonly AuthorityGrant[]): AuthorityGrant[] {
  return grants.filter(
    (grant) =>
      grant.scopeKind === 'company' &&
      grant.permission === 'allow' &&
      key(grant) === key(WEB_PAGES),
  );
}

/** What to remove and add to allow web pages, or to stop allowing them. */
export function webPageChanges(grants: readonly AuthorityGrant[], isOn: boolean): GrantChanges {
  return isOn
    ? { remove: [], add: [allow(WEB_PAGES)] }
    : { remove: webPageGrants(grants).map(({ id }) => id), add: [] };
}

/** What keeps the shell from this workspace's CEO. */
function ceoShellDenials(grants: readonly AuthorityGrant[]): AuthorityGrant[] {
  return grants.filter(
    (grant) =>
      grant.scopeKind === 'company' &&
      grant.permission !== 'allow' &&
      key(grant) === key(CEO_SHELL),
  );
}

export function isCeoShellOn(grants: readonly AuthorityGrant[]): boolean {
  return ceoShellDenials(grants).length === 0;
}

/** What to remove and add to give the CEO the shell, or to take it away. */
export function ceoShellChanges(grants: readonly AuthorityGrant[], isOn: boolean): GrantChanges {
  return isOn
    ? { remove: ceoShellDenials(grants).map(({ id }) => id), add: [] }
    : { remove: [], add: [{ ...CEO_SHELL, permission: 'deny' }] };
}
