/** `roles.list` over the role pack the app ships: what Hire and Promote offer. */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { LEVEL_RANK } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { createRoleLoader } from '../services/role-loader.js';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

const rolePacksRoot = join(__dirname, '../../../../../role-packs/strategia-official/roles');

describe('roles.list', () => {
  const roleLoader = createRoleLoader({ rolePacksRoot });
  roleLoader.preload();
  const api = createIpcHandlers({ roleLookup: roleLoader } as unknown as IpcHandlerDeps);

  it('offers every role file except the ones the app uses for itself', async () => {
    const files = readdirSync(rolePacksRoot, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.md') && !file.startsWith('system'),
    );
    const roles = await api.rolesList();
    expect(roles).toHaveLength(files.length);
    expect(roles.map((role) => role.id)).toContain('chief-executive-officer');
    expect(roles.some((role) => role.id.startsWith('system-'))).toBe(false);
  });

  it('spells every level the way employees do', async () => {
    const roles = await api.rolesList();
    expect(roles).toContainEqual({
      id: 'vp-engineering',
      name: 'VP of Engineering',
      level: 'senior-management',
    });
    for (const role of roles) expect(LEVEL_RANK).toHaveProperty(role.level);
  });
});
