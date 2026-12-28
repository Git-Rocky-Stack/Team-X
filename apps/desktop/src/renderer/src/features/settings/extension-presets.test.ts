import type { AuthorityGrant } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  EXTENSION_PRESETS,
  type ExtensionPreset,
  activePreset,
  presetChanges,
} from './extension-presets.js';

function grant(id: string, resourceId: string, overrides: Partial<AuthorityGrant> = {}) {
  return {
    id,
    scopeKind: 'company',
    scopeId: 'co-1',
    resourceKind: resourceId.startsWith('{{') || resourceId.includes('\\') ? 'path' : 'capability',
    resourceId,
    permission: 'allow',
    metadata: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  } satisfies AuthorityGrant;
}

const grantsOf = (preset: ExtensionPreset) =>
  EXTENSION_PRESETS[preset].grants.map(({ resourceId }) =>
    grant(`${preset}:${resourceId}`, resourceId),
  );

const ids = (preset: ExtensionPreset) =>
  EXTENSION_PRESETS[preset].grants.map(({ resourceId }) => resourceId);

describe('extension presets', () => {
  it('gives Safe reading and vault search, but no writing and no shell', () => {
    expect(ids('safe')).toEqual(['filesystem.read', 'vault.search', '{{documents}}']);
  });

  it('adds writing, the shell and more folders under Standard', () => {
    expect(ids('standard')).toEqual(
      expect.arrayContaining([
        'filesystem.read',
        'filesystem.write',
        'shell',
        '{{documents}}',
        '{{desktop}}',
        '{{downloads}}',
      ]),
    );
  });

  it('gives Advanced every capability and no folder of its own', () => {
    expect(EXTENSION_PRESETS.advanced.grants).toEqual([
      { resourceKind: 'capability', resourceId: '*' },
    ]);
  });
});

describe('activePreset', () => {
  it.each(['safe', 'standard', 'advanced'] as const)('recognizes %s from its grants', (preset) => {
    expect(activePreset(grantsOf(preset))).toBe(preset);
  });

  it('matches nothing when a preset is incomplete, or when there are no grants', () => {
    expect(activePreset(grantsOf('standard').slice(1))).toBeNull();
    expect(activePreset([])).toBeNull();
  });

  it('ignores denials, and grants held by one employee', () => {
    const others = [
      grant('deny', 'shell', { permission: 'deny' }),
      grant('own', 'filesystem.write', { scopeKind: 'employee', scopeId: 'emp-1' }),
    ];
    expect(activePreset([...grantsOf('safe'), ...others])).toBe('safe');
  });
});

describe('presetChanges', () => {
  it('removes what the new preset lacks and adds only what is missing', () => {
    const { remove, add } = presetChanges(grantsOf('standard'), 'safe');
    expect(remove).toEqual([
      'standard:filesystem.write',
      'standard:shell',
      'standard:{{desktop}}',
      'standard:{{downloads}}',
    ]);
    expect(add).toEqual([]);
  });

  // Applying a preset used to delete every employee's own permissions, and to
  // pile the new preset on top of the workspace's old one.
  it('never touches employee, extension or hand-added permissions', () => {
    const own = [
      grant('emp', 'shell', { scopeKind: 'employee', scopeId: 'emp-1' }),
      grant('ext', 'shell', { scopeKind: 'extension', scopeId: 'ext-1' }),
      grant('folder', 'C:\\Projects'),
      grant('deny', 'filesystem.write', { permission: 'deny' }),
    ];
    expect(presetChanges([...own, ...grantsOf('standard')], 'advanced').remove).toEqual(
      grantsOf('standard').map(({ id }) => id),
    );
  });

  it('clears duplicates, keeping the first', () => {
    const grants = [...grantsOf('safe'), grant('again', 'filesystem.read')];
    expect(presetChanges(grants, 'safe')).toEqual({ remove: ['again'], add: [] });
  });
});
