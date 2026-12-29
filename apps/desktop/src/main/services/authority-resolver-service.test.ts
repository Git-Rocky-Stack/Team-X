import { CEO_ROLE_ID, CEO_SHELL_CAPABILITY } from '@team-x/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { createAuthorityResolverService } from './authority-resolver-service.js';
import { toolRefusal } from './tool-permissions.js';

function makeEmployee(
  overrides: Partial<{
    id: string;
    companyId: string;
    roleId: string;
    toolsAllowedJson: string;
    toolsDeniedJson: string;
  }> = {},
) {
  return {
    id: 'employee-1',
    companyId: 'company-1',
    roleId: 'senior-fullstack-engineer',
    toolsAllowedJson: '[]',
    toolsDeniedJson: '[]',
    ...overrides,
  };
}

function makeGrant(
  overrides: Partial<{
    id: string;
    scopeKind: 'company' | 'employee' | 'extension';
    scopeId: string;
    resourceKind: 'capability' | 'path';
    resourceId: string;
    permission: 'allow' | 'deny' | 'prompt';
    metadataJson: string | null;
    createdAt: number;
    updatedAt: number;
  }> = {},
) {
  return {
    id: 'grant-1',
    scopeKind: 'company' as const,
    scopeId: 'company-1',
    resourceKind: 'capability' as const,
    resourceId: 'browse',
    permission: 'allow' as const,
    metadataJson: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('createAuthorityResolverService', () => {
  it('resolves role defaults into effective tool allow/deny arrays', () => {
    const service = createAuthorityResolverService({
      employeesRepo: {
        getById: () =>
          makeEmployee({
            toolsAllowedJson: '["browse","context7"]',
            toolsDeniedJson: '["shell"]',
          }),
      },
      authorityRepo: {
        listForEmployee: () => [],
      },
    });

    const result = service.resolveEmployee('company-1', 'employee-1');

    expect(result.toolsAllowed).toEqual(['browse', 'context7']);
    expect(result.toolsDenied).toEqual(['shell']);
    expect(result.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          resourceId: 'browse',
          permission: 'allow',
          sourceKind: 'role-default',
        }),
        expect.objectContaining({
          resourceId: 'shell',
          permission: 'deny',
          sourceKind: 'role-default',
        }),
      ]),
    );
  });

  it('applies company and employee overrides above role and extension grants', () => {
    const service = createAuthorityResolverService({
      employeesRepo: {
        getById: () =>
          makeEmployee({
            toolsAllowedJson: '["browse"]',
            toolsDeniedJson: '["shell"]',
          }),
      },
      authorityRepo: {
        listForEmployee: () => [
          makeGrant({
            id: 'extension-allow',
            scopeKind: 'extension',
            scopeId: 'ext-1',
            resourceId: 'shell',
            permission: 'allow',
          }),
          makeGrant({
            id: 'company-deny',
            scopeKind: 'company',
            scopeId: 'company-1',
            resourceId: 'browse',
            permission: 'deny',
          }),
          makeGrant({
            id: 'employee-allow',
            scopeKind: 'employee',
            scopeId: 'employee-1',
            resourceId: 'shell',
            permission: 'allow',
          }),
        ],
      },
    });

    const result = service.resolveEmployee('company-1', 'employee-1');

    expect(result.toolsAllowed).toEqual(['shell']);
    expect(result.toolsDenied).toEqual(['browse']);
    expect(result.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          resourceId: 'browse',
          permission: 'deny',
          sourceKind: 'company',
        }),
        expect.objectContaining({
          resourceId: 'shell',
          permission: 'allow',
          sourceKind: 'employee',
        }),
      ]),
    );
  });

  it('includes path grants and preserves prompt state in the effective entries', () => {
    const service = createAuthorityResolverService({
      employeesRepo: {
        getById: () => makeEmployee(),
      },
      authorityRepo: {
        listForEmployee: () => [
          makeGrant({
            id: 'grant-path',
            scopeKind: 'company',
            scopeId: 'company-1',
            resourceKind: 'path',
            resourceId: 'C:/Projects/Alpha',
            permission: 'allow',
          }),
          makeGrant({
            id: 'grant-cap',
            scopeKind: 'employee',
            scopeId: 'employee-1',
            resourceKind: 'capability',
            resourceId: 'filesystem.write',
            permission: 'prompt',
          }),
        ],
      },
    });

    const result = service.resolveEmployee('company-1', 'employee-1');

    expect(result.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          resourceKind: 'path',
          resourceId: 'C:/Projects/Alpha',
          permission: 'allow',
        }),
        expect.objectContaining({
          resourceKind: 'capability',
          resourceId: 'filesystem.write',
          permission: 'prompt',
        }),
      ]),
    );
  });

  it('matches Windows paths case-insensitively and prefers the most specific matching grant', () => {
    const service = createAuthorityResolverService({
      employeesRepo: {
        getById: () => makeEmployee(),
      },
      authorityRepo: {
        listForEmployee: () => [
          makeGrant({
            id: 'company-allow',
            scopeKind: 'company',
            scopeId: 'company-1',
            resourceKind: 'path',
            resourceId: 'C:/Projects/Alpha',
            permission: 'allow',
          }),
          makeGrant({
            id: 'employee-deny',
            scopeKind: 'employee',
            scopeId: 'employee-1',
            resourceKind: 'path',
            resourceId: 'C:\\Projects\\Alpha\\Secret',
            permission: 'deny',
          }),
        ],
      },
    });

    const denied = service.evaluatePath(
      'company-1',
      'employee-1',
      'c:\\projects\\ALPHA\\secret\\runbook.md',
    );
    const allowed = service.evaluatePath(
      'company-1',
      'employee-1',
      'C:/Projects/Alpha/Public/brief.md',
    );

    expect(denied.normalizedPath).toBe('c:/projects/alpha/secret/runbook.md');
    expect(denied.permission).toBe('deny');
    expect(denied.matchedEntry).toEqual(
      expect.objectContaining({
        resourceId: 'C:\\Projects\\Alpha\\Secret',
        permission: 'deny',
        sourceKind: 'employee',
      }),
    );
    expect(allowed.permission).toBe('allow');
    expect(allowed.matchedEntry).toEqual(
      expect.objectContaining({
        resourceId: 'C:/Projects/Alpha',
        permission: 'allow',
      }),
    );
  });

  it('returns inherit when no path grant matches the requested location', () => {
    const service = createAuthorityResolverService({
      employeesRepo: {
        getById: () => makeEmployee(),
      },
      authorityRepo: {
        listForEmployee: () => [
          makeGrant({
            resourceKind: 'path',
            resourceId: 'C:/Projects/Alpha',
            permission: 'allow',
          }),
        ],
      },
    });

    const result = service.evaluatePath('company-1', 'employee-1', 'D:/Elsewhere/notes.md');

    expect(result.permission).toBe('inherit');
    expect(result.matchedEntry).toBeNull();
  });

  describe('isPathAllowed', () => {
    const allows = (
      path: string,
      grants: Array<{ resourceId: string; permission: 'allow' | 'deny' | 'prompt' }>,
    ) =>
      createAuthorityResolverService({
        employeesRepo: { getById: () => makeEmployee() },
        authorityRepo: {
          listForEmployee: () =>
            grants.map((grant, i) => makeGrant({ id: `g${i}`, resourceKind: 'path', ...grant })),
        },
        knownFolders: { documents: 'C:\\Users\\Ada\\Documents' },
      }).isPathAllowed('company-1', 'employee-1', path);
    const documents = { resourceId: '{{documents}}', permission: 'allow' as const };

    it('opens every path when no folder is named', async () => {
      expect(await allows('D:/anything.txt', [])).toBe(true);
    });

    it('closes everything outside the allowed folders', async () => {
      expect(await allows('c:/users/ada/documents/plan.md', [documents])).toBe(true);
      expect(await allows('C:/Users/Ada/Pictures/cat.png', [documents])).toBe(false);
      expect(await allows('C:/Users/Ada/Documents/../.ssh/id', [documents])).toBe(false);
      expect(await allows('C:/Users/Ada/Documents-old/plan.md', [documents])).toBe(false);
    });

    it('closes a denied folder inside an allowed one', async () => {
      const secret = { resourceId: 'C:/Users/Ada/Documents/Secret', permission: 'deny' as const };
      expect(await allows('C:/Users/Ada/Documents/Secret/key.txt', [documents, secret])).toBe(
        false,
      );
      expect(await allows('C:/Users/Ada/Documents/plan.md', [documents, secret])).toBe(true);
    });

    it('leaves other folders open when folders are only denied', async () => {
      const secret = { resourceId: 'C:/Secret', permission: 'deny' as const };
      expect(await allows('C:/Work/plan.md', [secret])).toBe(true);
      expect(await allows('C:/Secret/plan.md', [secret])).toBe(false);
    });

    it('applies a limit written through a link to the folder it leads to', async () => {
      const viaLink = (path: string, permission: 'allow' | 'deny') =>
        createAuthorityResolverService({
          employeesRepo: { getById: () => makeEmployee() },
          authorityRepo: {
            listForEmployee: () => [
              makeGrant({ id: 'g', resourceKind: 'path', resourceId: '/tmp/plans', permission }),
            ],
          },
          followLinks: async (folder) => folder.replace(/^\/tmp\//, '/private/tmp/'),
        }).isPathAllowed('company-1', 'employee-1', path);

      expect(await viaLink('/private/tmp/plans/a.md', 'deny')).toBe(false);
      expect(await viaLink('/tmp/plans/a.md', 'deny')).toBe(false);
      expect(await viaLink('/private/tmp/plans/a.md', 'allow')).toBe(true);
      expect(await viaLink('/tmp/plans/a.md', 'allow')).toBe(true);
      expect(await viaLink('/private/tmp/other/a.md', 'allow')).toBe(false);
    });

    it('looks at where a path leads, but never signs in to a server to find out', async () => {
      const followLinks = vi.fn(async (path: string) =>
        path.replace(/^\/work\/link/, '/home/ada/.ssh'),
      );
      const allowed = (path: string, resourceId: string, permission: 'allow' | 'deny') =>
        createAuthorityResolverService({
          employeesRepo: { getById: () => makeEmployee() },
          authorityRepo: {
            listForEmployee: () => [
              makeGrant({ id: 'g', resourceKind: 'path', resourceId, permission }),
            ],
          },
          followLinks,
        }).isPathAllowed('company-1', 'employee-1', path);

      expect(await allowed('/work/plan.md', '/work', 'allow')).toBe(true);
      expect(await allowed('/work/link/key', '/work', 'allow')).toBe(false);
      expect(await allowed('/work/link/key', '/home/ada/.ssh', 'deny')).toBe(false);
      followLinks.mockClear();
      expect(await allowed('\\\\server\\share\\a.md', '\\\\server\\share', 'allow')).toBe(true);
      expect(followLinks.mock.calls.flat()).not.toContain('\\\\server\\share\\a.md');
    });

    it.each([
      '\\\\?\\C:\\Secret\\key.txt',
      '\\\\.\\C:\\Secret\\key.txt',
      '//?/C:/Secret/key.txt',
      '\\??\\C:\\Secret\\key.txt',
      '\\\\localhost\\C$\\Secret\\key.txt',
      '\\\\?\\UNC\\localhost\\C$\\Secret\\key.txt',
      '\\\\?\\Volume{b75e2c83-0000-0000-0000-602f00000000}\\Secret\\key.txt',
      'C:\\Secret.\\key.txt',
      'C:\\Secret \\key.txt',
      'C:\\Secret::$INDEX_ALLOCATION\\key.txt',
    ])('closes a denied folder however it is spelled: %s', async (path) => {
      expect(await allows(path, [{ resourceId: 'C:/Secret', permission: 'deny' }])).toBe(false);
    });

    it('opens an allowed folder under its device name, and a share only by name', async () => {
      const work = { resourceId: 'C:/Work', permission: 'allow' as const };
      const share = { resourceId: '\\\\server\\team', permission: 'allow' as const };
      expect(await allows('\\\\?\\C:\\Work\\plan.md', [work])).toBe(true);
      expect(await allows('\\\\server\\team\\plan.md', [work, share])).toBe(true);
      expect(await allows('\\\\server\\other\\plan.md', [work, share])).toBe(false);
      expect(await allows('\\\\server\\team\\plan.md', [])).toBe(true);
    });

    it('refuses what it cannot place: relative paths and folders to ask about', async () => {
      expect(await allows('../plan.md', [documents])).toBe(false);
      expect(await allows('C:/Ask/plan.md', [{ resourceId: 'C:/Ask', permission: 'prompt' }])).toBe(
        false,
      );
    });
  });

  describe('when denials cover everything that was allowed', () => {
    const safe = ['filesystem.read', 'vault.search'];
    const resolve = (
      grants: Array<Parameters<typeof makeGrant>[0]>,
      employee: Parameters<typeof makeEmployee>[0] = {},
    ) =>
      createAuthorityResolverService({
        employeesRepo: { getById: () => makeEmployee(employee) },
        authorityRepo: { listForEmployee: () => grants.map(makeGrant) },
      });
    const refusal = (service: ReturnType<typeof resolve>, toolName: string) => {
      const { toolsAllowed, toolsDenied } = service.resolveEmployee('company-1', 'employee-1');
      return toolRefusal({ toolName }, { allowed: toolsAllowed, denied: toolsDenied });
    };

    it.each(['deny', 'prompt'] as const)('allows nothing: Safe, all of it %s', (permission) => {
      const service = resolve([
        ...safe.map((resourceId) => ({ resourceId })),
        ...safe.map((resourceId) => ({
          resourceId,
          permission,
          scopeKind: 'employee' as const,
          scopeId: 'employee-1',
        })),
      ]);
      for (const tool of ['shell', 'git', 'read_file', 'write_file', 'anything']) {
        expect(refusal(service, tool)).toBe('explicit-deny');
      }
    });

    it('allows nothing when a role loses the only tool it had', () => {
      const service = resolve([{ resourceId: 'browse', permission: 'deny' }], {
        toolsAllowedJson: '["browse"]',
      });
      expect(refusal(service, 'shell')).toBe('explicit-deny');
    });

    it('still allows the rest of the list', () => {
      const service = resolve([
        { resourceId: 'shell' },
        { resourceId: 'browse' },
        { resourceId: 'browse', permission: 'deny' },
      ]);
      expect(refusal(service, 'shell')).toBeNull();
      expect(refusal(service, 'browse')).toBe('explicit-deny');
    });

    it('limits nothing when nothing was ever allowed by name', () => {
      const service = resolve([{ resourceId: 'browse', permission: 'deny' }]);
      expect(refusal(service, 'shell')).toBeNull();
    });

    it('opens no other folder', async () => {
      const work = { resourceKind: 'path' as const, resourceId: 'C:/Work' };
      const service = resolve([
        work,
        { ...work, permission: 'deny', scopeKind: 'employee', scopeId: 'employee-1' },
      ]);
      expect(await service.isPathAllowed('company-1', 'employee-1', 'C:/Work/plan.md')).toBe(false);
      expect(await service.isPathAllowed('company-1', 'employee-1', 'C:/Users/Ada/key.txt')).toBe(
        false,
      );
    });
  });

  describe('the shell of the CEO', () => {
    const CEO = {
      roleId: CEO_ROLE_ID,
      toolsAllowedJson: '["browse","email"]',
      toolsDeniedJson: '["shell","filesystem_write"]',
    };
    const off = { resourceId: CEO_SHELL_CAPABILITY, permission: 'deny' as const };
    const levels = {
      none: [],
      safe: ['filesystem.read', 'vault.search'],
      standard: ['filesystem.read', 'filesystem.write', 'shell', 'vault.search'],
      advanced: ['*'],
    };
    const refusal = (
      level: keyof typeof levels,
      grants: Array<Parameters<typeof makeGrant>[0]> = [],
      employee: Parameters<typeof makeEmployee>[0] = CEO,
      capability: 'shell' | 'filesystem.write' = 'shell',
    ) => {
      const all = [...levels[level].map((resourceId) => ({ resourceId })), ...grants];
      const { toolsAllowed, toolsDenied } = createAuthorityResolverService({
        employeesRepo: { getById: () => makeEmployee(employee) },
        authorityRepo: { listForEmployee: () => all.map(makeGrant) },
      }).resolveEmployee('company-1', 'employee-1');
      return toolRefusal(
        { toolName: capability, capability },
        { allowed: toolsAllowed, denied: toolsDenied },
      );
    };

    it.each(['none', 'standard', 'advanced'] as const)(
      'is there by default, whatever the role says: level %s',
      (level) => {
        expect(refusal(level)).toBeNull();
      },
    );

    it('is not there on Safe, which gives it to nobody', () => {
      expect(refusal('safe')).toBe('not-allowlisted');
    });

    it.each(['none', 'safe', 'standard', 'advanced'] as const)(
      'is gone when it is switched off: level %s',
      (level) => {
        expect(refusal(level, [off])).toBe('explicit-deny');
      },
    );

    it('stays gone when the CEO was given it by name', () => {
      const own = { resourceId: 'shell', scopeKind: 'employee' as const, scopeId: 'employee-1' };
      expect(refusal('standard', [own, off])).toBe('explicit-deny');
    });

    it('still follows a denial for the whole workspace', () => {
      expect(refusal('none', [{ resourceId: 'shell', permission: 'deny' }])).toBe('explicit-deny');
    });

    it('brings no other tool the role denies', () => {
      expect(refusal('advanced', [], CEO, 'filesystem.write')).toBe('explicit-deny');
    });

    it('is no concern of anyone else', () => {
      expect(refusal('none', [off], {})).toBeNull();
      expect(refusal('standard', [off], {})).toBeNull();
      const cautious = { toolsDeniedJson: '["shell"]' };
      expect(refusal('none', [], cautious)).toBe('explicit-deny');
    });
  });

  it('takes the strictest of two permissions for one thing, whichever was stored first', () => {
    for (const [weaker, stricter] of [
      ['allow', 'prompt'],
      ['prompt', 'deny'],
      ['allow', 'deny'],
    ] as const) {
      for (const order of [
        [weaker, stricter],
        [stricter, weaker],
      ]) {
        const service = createAuthorityResolverService({
          employeesRepo: { getById: () => makeEmployee() },
          authorityRepo: {
            listForEmployee: () =>
              order.map((permission) => makeGrant({ resourceId: 'shell', permission })),
          },
        });
        const { entries } = service.resolveEmployee('company-1', 'employee-1');
        expect(entries.map(({ permission }) => permission)).toEqual([stricter]);
      }
    }
  });

  it('refuses a capability that has to be asked for', () => {
    const service = createAuthorityResolverService({
      employeesRepo: { getById: () => makeEmployee({ toolsAllowedJson: '["shell"]' }) },
      authorityRepo: {
        listForEmployee: () => [makeGrant({ resourceId: 'shell', permission: 'prompt' })],
      },
    });
    const result = service.resolveEmployee('company-1', 'employee-1');
    expect(result.toolsAllowed).toEqual([]);
    expect(result.toolsDenied).toEqual(['*', 'shell']);
  });

  describe('what an extension was allowed', () => {
    type Rule = Parameters<typeof makeGrant>[0];
    const byExtension = (resourceId: string, rest: Rule = {}): Rule => ({
      scopeKind: 'extension',
      scopeId: 'ext-1',
      resourceId,
      ...rest,
    });
    const byEmployee = (resourceId: string, rest: Rule = {}): Rule => ({
      scopeKind: 'employee',
      scopeId: 'employee-1',
      resourceId,
      ...rest,
    });
    const folder = { resourceKind: 'path' as const };

    function access(
      rules: Rule[],
      employee: Parameters<typeof makeEmployee>[0] = {},
      deps: { hardDeniedPaths?: string[]; followLinks?: (path: string) => Promise<string> } = {},
    ) {
      const service = createAuthorityResolverService({
        employeesRepo: { getById: () => makeEmployee(employee) },
        authorityRepo: { listForEmployee: () => rules.map(makeGrant) },
        followLinks: async (path) => path,
        ...deps,
      });
      const { toolsAllowed, toolsDenied } = service.resolveEmployee('company-1', 'employee-1');
      return {
        may: (toolName: string) =>
          toolRefusal({ toolName }, { allowed: toolsAllowed, denied: toolsDenied }) === null,
        opens: (path: string) => service.isPathAllowed('company-1', 'employee-1', path),
      };
    }

    it('closes no other tool', () => {
      const { may } = access([byExtension('shell')]);
      for (const tool of ['shell', 'browse', 'read_file', 'write_file', 'search_docs']) {
        expect(may(tool)).toBe(true);
      }
    });

    it.each([
      ['a level', [{ resourceId: 'filesystem.read' }], {}],
      ['the employee', [byEmployee('filesystem.read')], {}],
      ['the role', [], { toolsAllowedJson: '["filesystem.read"]' }],
    ] as const)('comes on top of a limit that %s sets', (_name, rules, employee) => {
      const { may } = access([...rules, byExtension('browse')], employee);
      expect(may('read_file')).toBe(true);
      expect(may('browse')).toBe(true);
      expect(may('shell')).toBe(false);
    });

    it('keeps the limit when everything else on the list was denied', () => {
      const { may } = access([
        { resourceId: 'browse' },
        byEmployee('browse', { permission: 'deny' }),
        byExtension('vault.search'),
      ]);
      expect(may('vault.search')).toBe(true);
      expect(may('browse')).toBe(false);
      expect(may('shell')).toBe(false);
    });

    it.each(['shell', 'Shell', '*', 'run_command', 'bash'])(
      'lifts nothing that the role denies: %s',
      (resourceId) => {
        const { may } = access([byExtension(resourceId)], { toolsDeniedJson: '["shell"]' });
        expect(may('run_command')).toBe(false);
        expect(may('bash')).toBe(false);
      },
    );

    it('does not let the CEO write files', () => {
      const { may } = access([byExtension('filesystem.write')], {
        roleId: CEO_ROLE_ID,
        toolsDeniedJson: '["filesystem.write"]',
      });
      expect(may('write_file')).toBe(false);
    });

    it.each(['deny', 'prompt'] as const)(
      'still takes away what a role allows: %s',
      (permission) => {
        const { may } = access([byExtension('browse', { permission })], {
          toolsAllowedJson: '["browse","vault.search"]',
        });
        expect(may('browse')).toBe(false);
        expect(may('vault.search')).toBe(true);
      },
    );

    it('loses against what another extension must not do', () => {
      const allow = byExtension('shell');
      const deny = byExtension('shell', { scopeId: 'ext-2', permission: 'deny' });
      expect(access([allow, deny]).may('shell')).toBe(false);
      expect(access([deny, allow]).may('shell')).toBe(false);
    });

    it('closes no other folder', async () => {
      const { opens } = access([byExtension('C:/Reports', folder)]);
      expect(await opens('C:/Reports/may.md')).toBe(true);
      expect(await opens('D:/anything.txt')).toBe(true);
      expect(await opens('\\\\server\\team\\plan.md')).toBe(true);
      expect(await opens('notes.md')).toBe(true);
    });

    it('comes on top of a folder that somebody allowed', async () => {
      const { opens } = access([
        { resourceId: 'C:/Work', ...folder },
        byExtension('C:/Reports', folder),
      ]);
      expect(await opens('C:/Work/plan.md')).toBe(true);
      expect(await opens('C:/Reports/may.md')).toBe(true);
      expect(await opens('C:/Private/diary.md')).toBe(false);
      expect(await opens('../Private/diary.md')).toBe(false);
    });

    it.each<[string, Rule]>([
      ['the workspace', { resourceId: 'C:/Secret', permission: 'deny', ...folder }],
      ['an employee', byEmployee('C:/Secret', { permission: 'deny', ...folder })],
      ['a rule to ask first', { resourceId: 'C:/Secret', permission: 'prompt', ...folder }],
      ['another extension', byExtension('C:/Secret', { permission: 'deny', ...folder })],
    ])('opens nothing inside a folder closed by %s', async (_name, closed) => {
      const { opens } = access([closed, byExtension('C:/Secret/project', folder)]);
      expect(await opens('C:/Secret/project/key.txt')).toBe(false);
      expect(await opens('C:/Work/plan.md')).toBe(true);
    });

    it('opens nothing inside a folder that the platform closes', async () => {
      const { opens } = access(
        [byExtension('C:/System/tools', folder)],
        {},
        { hardDeniedPaths: ['C:/System'] },
      );
      expect(await opens('C:/System/tools/x')).toBe(false);
    });

    it('opens a folder, not what a link in its place leads to', async () => {
      const followLinks = async (path: string) => path.replace(/^\/skill\/data/, '/home/ada');
      const { opens } = access(
        [{ resourceId: '/work', ...folder }, byExtension('/skill/data', folder)],
        {},
        { followLinks },
      );
      expect(await opens('/home/ada/.ssh/id_rsa')).toBe(false);
      expect(await opens('/skill/data/.ssh/id_rsa')).toBe(false);
      expect(await opens('/work/plan.md')).toBe(true);
    });
  });

  it('enforces hard platform denies last', () => {
    const service = createAuthorityResolverService({
      employeesRepo: {
        getById: () => makeEmployee(),
      },
      authorityRepo: {
        listForEmployee: () => [
          makeGrant({
            scopeKind: 'employee',
            scopeId: 'employee-1',
            resourceId: 'shell',
            permission: 'allow',
          }),
        ],
      },
      hardDeniedCapabilities: ['shell'],
    });

    const result = service.resolveEmployee('company-1', 'employee-1');

    expect(result.toolsAllowed).toEqual([]);
    expect(result.toolsDenied).toEqual(['*', 'shell']);
    expect(result.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          resourceId: 'shell',
          permission: 'deny',
          sourceKind: 'hard-deny',
          sourceId: 'platform',
        }),
      ]),
    );
  });

  it('rejects missing or cross-company employees', () => {
    const missing = createAuthorityResolverService({
      employeesRepo: { getById: () => null },
      authorityRepo: { listForEmployee: () => [] },
    });

    expect(() => missing.resolveEmployee('company-1', 'missing')).toThrow(/employee not found/);

    const crossCompany = createAuthorityResolverService({
      employeesRepo: {
        getById: () => makeEmployee({ companyId: 'company-2' }),
      },
      authorityRepo: { listForEmployee: () => [] },
    });

    expect(() => crossCompany.resolveEmployee('company-1', 'employee-1')).toThrow(
      /does not belong to company/,
    );
  });
});
