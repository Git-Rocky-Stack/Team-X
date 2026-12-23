import type { PrivacyTier } from '@team-x/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { createToolAccessResolver, hasShellDespiteRole } from './tool-access.js';

describe('createToolAccessResolver', () => {
  it('reads the rules of the employee, their folders and the privacy limit', async () => {
    let tier: PrivacyTier = 'proprietary-cloud';
    const isPathAllowed = vi.fn(async (_company: string, _employee: string, path: string) =>
      path.startsWith('C:/work'),
    );
    const resolveAccess = createToolAccessResolver({
      authorityResolver: {
        resolveEmployee: (companyId, employeeId) => ({
          companyId,
          employeeId,
          entries: [],
          toolsAllowed: ['filesystem.read'],
          toolsDenied: ['shell'],
        }),
        isPathAllowed,
      },
      getMaxPrivacyTier: () => tier,
    });

    const access = resolveAccess({ employee: { id: 'emp-1' }, company: { id: 'co-1' } });

    expect(access).toMatchObject({ allowed: ['filesystem.read'], denied: ['shell'] });
    expect(await access.isPathAllowed('C:/work/a.md')).toBe(true);
    expect(await access.isPathAllowed('C:/home/a.md')).toBe(false);
    expect(isPathAllowed).toHaveBeenCalledWith('co-1', 'emp-1', 'C:/work/a.md');
    expect(access.isLocalOnly()).toBe(false);
    tier = 'local';
    expect(access.isLocalOnly()).toBe(true);
  });
});

describe('hasShellDespiteRole', () => {
  const ceo = { toolsDeniedJson: '["shell","filesystem_write"]' };
  const opened = { allowed: ['shell'], denied: ['filesystem_write'] };

  it('is true only when the role says no and the workspace says yes', () => {
    expect(hasShellDespiteRole(ceo, opened)).toBe(true);
    expect(hasShellDespiteRole({ toolsDeniedJson: '[]' }, opened)).toBe(false);
    expect(hasShellDespiteRole(ceo, { allowed: ['shell'], denied: ['shell'] })).toBe(false);
    expect(hasShellDespiteRole(ceo, { allowed: ['filesystem.read'], denied: [] })).toBe(false);
  });
});
