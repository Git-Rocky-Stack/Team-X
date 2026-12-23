import type { AuthorityGrant, AuthorityResourceKind } from '@team-x/shared-types';

export type ExtensionPreset = 'safe' | 'standard' | 'advanced';

interface PresetGrant {
  resourceKind: AuthorityResourceKind;
  resourceId: string;
}

const capability = (resourceId: string): PresetGrant => ({
  resourceKind: 'capability',
  resourceId,
});
const folder = (resourceId: string): PresetGrant => ({ resourceKind: 'path', resourceId });

export const EXTENSION_PRESETS: Record<
  ExtensionPreset,
  { label: string; hint: string; grants: readonly PresetGrant[] }
> = {
  safe: {
    label: 'Safe',
    hint: 'Reads Documents and searches the vault. No shell, no writing.',
    grants: [capability('filesystem.read'), capability('vault.search'), folder('{{documents}}')],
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

const key = (grant: PresetGrant) => `${grant.resourceKind}:${grant.resourceId}`;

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

/** What to remove and add so that exactly `preset` is in force. The rest is left alone. */
export function presetChanges(
  grants: readonly AuthorityGrant[],
  preset: ExtensionPreset,
): { remove: string[]; add: PresetGrant[] } {
  const wanted = new Map(EXTENSION_PRESETS[preset].grants.map((grant) => [key(grant), grant]));
  const remove: string[] = [];
  for (const grant of presetGrants(grants)) {
    // The first copy of a wanted grant stays; later copies are duplicates.
    if (!wanted.delete(key(grant))) remove.push(grant.id);
  }
  return { remove, add: [...wanted.values()] };
}
