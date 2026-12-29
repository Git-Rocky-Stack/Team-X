import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { companies, employees } from '../schema.js';
import { type TestDbHandle, makeTestDb } from '../test-helpers.js';

import {
  createAuthorityRepo,
  createExtensionsRepo,
  createSkillAssignmentsRepo,
} from './extensions.js';

let ctx: TestDbHandle;
let extensionsRepo: ReturnType<typeof createExtensionsRepo>;
let skillAssignmentsRepo: ReturnType<typeof createSkillAssignmentsRepo>;
let authorityRepo: ReturnType<typeof createAuthorityRepo>;

const COMPANY_ID = 'company-alpha';
const OTHER_COMPANY_ID = 'company-beta';
const EMPLOYEE_ID = 'employee-alpha';
const OTHER_EMPLOYEE_ID = 'employee-beta';

beforeEach(async () => {
  ctx = await makeTestDb();
  extensionsRepo = createExtensionsRepo(ctx.db);
  skillAssignmentsRepo = createSkillAssignmentsRepo(ctx.db);
  authorityRepo = createAuthorityRepo(ctx.db);

  ctx.db
    .insert(companies)
    .values([
      {
        id: COMPANY_ID,
        name: 'Alpha',
        slug: 'alpha',
        createdAt: 1,
        settingsJson: '{}',
        icon: null,
        theme: 'dark',
        status: 'running',
      },
      {
        id: OTHER_COMPANY_ID,
        name: 'Beta',
        slug: 'beta',
        createdAt: 2,
        settingsJson: '{}',
        icon: null,
        theme: 'dark',
        status: 'running',
      },
    ])
    .run();

  ctx.db
    .insert(employees)
    .values([
      {
        id: EMPLOYEE_ID,
        companyId: COMPANY_ID,
        rolePackId: 'strategia-official',
        roleId: 'ceo',
        roleMdSha: 'sha-alpha',
        level: 'officer',
        name: 'Alpha CEO',
        title: 'CEO',
        createdAt: 1,
      },
      {
        id: OTHER_EMPLOYEE_ID,
        companyId: OTHER_COMPANY_ID,
        rolePackId: 'strategia-official',
        roleId: 'ceo',
        roleMdSha: 'sha-beta',
        level: 'officer',
        name: 'Beta CEO',
        title: 'CEO',
        createdAt: 2,
      },
    ])
    .run();
});

afterEach(() => ctx.close());

describe('extensions repos', () => {
  it('lists global and company-scoped extensions for a workspace', () => {
    const globalId = extensionsRepo.create({
      companyId: null,
      kind: 'skill',
      name: 'Global Skill',
      slug: 'global-skill',
      sourceKind: 'template',
      sourceRef: 'builtin://global-skill',
    });
    const companyId = extensionsRepo.create({
      companyId: COMPANY_ID,
      kind: 'mcp',
      name: 'Alpha MCP',
      slug: 'alpha-mcp',
      sourceKind: 'local',
      sourceRef: 'C:/skills/alpha-mcp',
      runtimeRefId: 'mcp-runtime-1',
    });

    const rows = extensionsRepo.listByCompany(COMPANY_ID);

    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([globalId, companyId]));
    expect(extensionsRepo.listSkillsByCompany(COMPANY_ID).map((row) => row.id)).toEqual([globalId]);
  });

  it('round-trips workspace and employee skill assignments', () => {
    const extensionId = extensionsRepo.create({
      companyId: COMPANY_ID,
      kind: 'skill',
      name: 'Ops Skill',
      slug: 'ops-skill',
      sourceKind: 'github',
      sourceRef: 'github.com/team-x/ops-skill',
    });

    const workspaceAssignmentId = skillAssignmentsRepo.create({
      extensionId,
      companyId: COMPANY_ID,
      source: 'workspace-default',
    });
    const employeeAssignmentId = skillAssignmentsRepo.create({
      extensionId,
      companyId: COMPANY_ID,
      employeeId: EMPLOYEE_ID,
      enabled: false,
      source: 'employee-override',
    });

    const companyAssignments = skillAssignmentsRepo.listByCompany(COMPANY_ID);
    const employeeAssignments = skillAssignmentsRepo.listByEmployee(COMPANY_ID, EMPLOYEE_ID);

    expect(companyAssignments.map((row) => row.id)).toEqual(
      expect.arrayContaining([workspaceAssignmentId, employeeAssignmentId]),
    );
    expect(employeeAssignments.map((row) => row.id)).toEqual([employeeAssignmentId]);
  });

  it('filters authority grants to the requested company scope', () => {
    const companyExtensionId = extensionsRepo.create({
      companyId: COMPANY_ID,
      kind: 'skill',
      name: 'Alpha Skill',
      slug: 'alpha-skill',
      sourceKind: 'local',
      sourceRef: 'C:/skills/alpha',
    });
    const otherExtensionId = extensionsRepo.create({
      companyId: OTHER_COMPANY_ID,
      kind: 'skill',
      name: 'Beta Skill',
      slug: 'beta-skill',
      sourceKind: 'local',
      sourceRef: 'C:/skills/beta',
    });

    const companyGrantId = authorityRepo.createGrant({
      scopeKind: 'company',
      scopeId: COMPANY_ID,
      resourceKind: 'capability',
      resourceId: 'mcp.manage',
      permission: 'allow',
    });
    const employeeGrantId = authorityRepo.createGrant({
      scopeKind: 'employee',
      scopeId: EMPLOYEE_ID,
      resourceKind: 'path',
      resourceId: 'C:/Projects/Alpha',
      permission: 'allow',
    });
    const extensionGrantId = authorityRepo.createGrant({
      scopeKind: 'extension',
      scopeId: companyExtensionId,
      resourceKind: 'capability',
      resourceId: 'filesystem.write',
      permission: 'prompt',
    });
    authorityRepo.createGrant({
      scopeKind: 'employee',
      scopeId: OTHER_EMPLOYEE_ID,
      resourceKind: 'path',
      resourceId: 'C:/Projects/Beta',
      permission: 'allow',
    });
    authorityRepo.createGrant({
      scopeKind: 'extension',
      scopeId: otherExtensionId,
      resourceKind: 'capability',
      resourceId: 'network',
      permission: 'allow',
    });

    const companyRows = authorityRepo.listByCompany(COMPANY_ID);
    const employeeRows = authorityRepo.listForEmployee(COMPANY_ID, EMPLOYEE_ID);

    expect(companyRows.map((row) => row.id)).toEqual(
      expect.arrayContaining([companyGrantId, employeeGrantId, extensionGrantId]),
    );
    expect(employeeRows.map((row) => row.id)).toEqual(
      expect.arrayContaining([companyGrantId, employeeGrantId, extensionGrantId]),
    );
    expect(companyRows.some((row) => row.scopeId === OTHER_EMPLOYEE_ID)).toBe(false);
  });

  describe('what an extension was allowed counts', () => {
    type State = Parameters<typeof extensionsRepo.update>[1];

    function rulesOf(
      kind: 'skill' | 'mcp',
      state: State,
      assignments: [employeeId: string | null, enabled: boolean][],
    ) {
      const extensionId = extensionsRepo.create({
        companyId: COMPANY_ID,
        kind,
        name: 'Reports',
        slug: 'reports',
        sourceKind: 'local',
        sourceRef: 'C:/skills/reports',
        enabled: true,
        trustState: 'trusted',
      });
      extensionsRepo.update(extensionId, state);
      for (const [employeeId, enabled] of assignments) {
        skillAssignmentsRepo.create({
          extensionId,
          companyId: COMPANY_ID,
          employeeId,
          enabled,
          source: employeeId ? 'employee-override' : 'workspace-default',
        });
      }
      for (const permission of ['allow', 'deny', 'prompt'] as const) {
        authorityRepo.createGrant({
          scopeKind: 'extension',
          scopeId: extensionId,
          resourceKind: 'capability',
          resourceId: `for-${permission}`,
          permission,
        });
      }
      return authorityRepo.listForEmployee(COMPANY_ID, EMPLOYEE_ID).map((row) => row.permission);
    }

    it.each<[string, 'skill' | 'mcp', State, [string | null, boolean][]]>([
      ['everyone uses the skill', 'skill', {}, [[null, true]]],
      ['this employee uses the skill', 'skill', {}, [[EMPLOYEE_ID, true]]],
      [
        'this employee uses it, and others do not',
        'skill',
        {},
        [
          [null, false],
          [EMPLOYEE_ID, true],
        ],
      ],
      ['the server is on', 'mcp', {}, []],
    ])('while %s', (_name, kind, state, assignments) => {
      expect(rulesOf(kind, state, assignments).sort()).toEqual(['allow', 'deny', 'prompt']);
    });

    // What it must not do stays forbidden: that is the safe side.
    it.each<[string, 'skill' | 'mcp', State, [string | null, boolean][]]>([
      ['the skill is off', 'skill', { enabled: false }, [[null, true]]],
      ['the skill waits for review', 'skill', { trustState: 'pending-review' }, [[null, true]]],
      ['the skill was refused', 'skill', { trustState: 'denied' }, [[null, true]]],
      ['nobody uses the skill', 'skill', {}, []],
      ['the workspace does not use the skill', 'skill', {}, [[null, false]]],
      [
        'this employee does not use the skill',
        'skill',
        {},
        [
          [null, true],
          [EMPLOYEE_ID, false],
        ],
      ],
      ['the server is off', 'mcp', { enabled: false }, []],
      ['the server waits for review', 'mcp', { trustState: 'pending-review' }, []],
    ])('not while %s, and its limits do', (_name, kind, state, assignments) => {
      expect(rulesOf(kind, state, assignments).sort()).toEqual(['deny', 'prompt']);
    });

    it('not for a skill that only another workspace uses', () => {
      const extensionId = extensionsRepo.create({
        companyId: null,
        kind: 'skill',
        name: 'Shared',
        slug: 'shared',
        sourceKind: 'local',
        sourceRef: 'shared',
        enabled: true,
        trustState: 'trusted',
      });
      skillAssignmentsRepo.create({
        extensionId,
        companyId: OTHER_COMPANY_ID,
        enabled: true,
        source: 'workspace-default',
      });
      authorityRepo.createGrant({
        scopeKind: 'extension',
        scopeId: extensionId,
        resourceKind: 'capability',
        resourceId: 'shell',
        permission: 'allow',
      });
      expect(authorityRepo.listForEmployee(COMPANY_ID, EMPLOYEE_ID)).toEqual([]);
      expect(authorityRepo.listForEmployee(OTHER_COMPANY_ID, OTHER_EMPLOYEE_ID)).toHaveLength(1);
    });
  });

  it('deletes every authority grant for one scope without touching sibling scopes', () => {
    const extensionId = extensionsRepo.create({
      companyId: COMPANY_ID,
      kind: 'skill',
      name: 'Disposable Skill',
      slug: 'disposable-skill',
      sourceKind: 'local',
      sourceRef: 'C:/skills/disposable',
    });
    const deletedA = authorityRepo.createGrant({
      scopeKind: 'extension',
      scopeId: extensionId,
      resourceKind: 'capability',
      resourceId: 'shell',
      permission: 'prompt',
    });
    const deletedB = authorityRepo.createGrant({
      scopeKind: 'extension',
      scopeId: extensionId,
      resourceKind: 'path',
      resourceId: 'C:/Projects/Alpha',
      permission: 'allow',
    });
    const retained = authorityRepo.createGrant({
      scopeKind: 'company',
      scopeId: COMPANY_ID,
      resourceKind: 'capability',
      resourceId: 'mcp.call',
      permission: 'allow',
    });

    authorityRepo.deleteGrantsByScope('extension', extensionId);

    expect(authorityRepo.getGrantById(deletedA)).toBeNull();
    expect(authorityRepo.getGrantById(deletedB)).toBeNull();
    expect(authorityRepo.getGrantById(retained)).not.toBeNull();
  });

  it('lists pending authority requests relevant to a company', () => {
    const extensionId = extensionsRepo.create({
      companyId: COMPANY_ID,
      kind: 'skill',
      name: 'Pending Skill',
      slug: 'pending-skill',
      sourceKind: 'local',
      sourceRef: 'C:/skills/pending',
    });
    const otherExtensionId = extensionsRepo.create({
      companyId: OTHER_COMPANY_ID,
      kind: 'skill',
      name: 'Other Pending Skill',
      slug: 'other-pending-skill',
      sourceKind: 'local',
      sourceRef: 'C:/skills/other-pending',
    });

    const pendingId = authorityRepo.createRequest({
      extensionId,
      resourceKind: 'path',
      resourceId: 'C:/Projects/Alpha',
      requestedPermission: 'allow',
    });
    authorityRepo.createRequest({
      extensionId: otherExtensionId,
      resourceKind: 'path',
      resourceId: 'C:/Projects/Beta',
      requestedPermission: 'allow',
    });
    authorityRepo.createRequest({
      extensionId,
      resourceKind: 'capability',
      resourceId: 'shell',
      requestedPermission: 'prompt',
      status: 'approved',
    });

    const rows = authorityRepo.listPendingByCompany(COMPANY_ID);

    expect(rows.map((row) => row.id)).toEqual([pendingId]);
  });

  it('lists and reviews authority requests with company scoping preserved', () => {
    const extensionId = extensionsRepo.create({
      companyId: COMPANY_ID,
      kind: 'skill',
      name: 'Scoped Skill',
      slug: 'scoped-skill',
      sourceKind: 'local',
      sourceRef: 'C:/skills/scoped',
    });

    const requestId = authorityRepo.createRequest({
      extensionId,
      resourceKind: 'capability',
      resourceId: 'shell',
      requestedPermission: 'allow',
      reason: 'Requested by install',
    });

    expect(authorityRepo.listRequestsByCompany(COMPANY_ID)).toEqual([
      expect.objectContaining({
        id: requestId,
        status: 'pending',
      }),
    ]);

    authorityRepo.reviewRequest({
      requestId,
      status: 'approved',
      reason: 'Approved for this workspace',
      reviewedAt: 99,
    });

    expect(authorityRepo.getRequestById(requestId)).toEqual(
      expect.objectContaining({
        id: requestId,
        status: 'approved',
        reason: 'Approved for this workspace',
        reviewedAt: 99,
      }),
    );
    expect(authorityRepo.listPendingByCompany(COMPANY_ID)).toEqual([]);
    expect(authorityRepo.listRequestsByCompany(COMPANY_ID, 'approved')).toEqual([
      expect.objectContaining({
        id: requestId,
        status: 'approved',
      }),
    ]);
  });
});
