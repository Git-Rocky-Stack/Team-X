/** Changing a workspace's permissions in one step, over a real database. */

import type { ChangeAuthorityGrantsRequest } from '@team-x/shared-types';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createAuthorityRepo } from '../db/repos/extensions.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

const OLD = ['filesystem.read', 'vault.search'];
const NEW = ['shell', 'network', 'filesystem.write'];
const allow = (resourceId: string) => ({
  resourceKind: 'capability' as const,
  resourceId,
  permission: 'allow' as const,
});

describe('authority.change', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let otherId: string;
  let employeeId: string;
  let repo: ReturnType<typeof createAuthorityRepo>;
  let api: ReturnType<typeof createIpcHandlers>;
  const bus = { emit: vi.fn() };

  beforeEach(async () => {
    bus.emit.mockReset();
    ctx = await makeTestDb();
    const companiesRepo = createCompaniesRepo(ctx.db);
    const employeesRepo = createEmployeesRepo(ctx.db);
    repo = createAuthorityRepo(ctx.db);
    companyId = companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    otherId = companiesRepo.create({ name: 'Beta', slug: 'beta' });
    employeeId = employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'dev',
      roleMdSha: 'sha',
      level: 'ic',
      name: 'Iris',
      title: 'Developer',
    });
    api = createIpcHandlers({
      companiesRepo,
      employeesRepo,
      authorityRepo: repo,
      bus,
    } as unknown as IpcHandlerDeps);
    // These workspaces hold only what the tests give them, not the Safe level of a new one.
    for (const id of [companyId, otherId]) {
      repo.changeGrants({ remove: repo.listByCompany(id).map((grant) => grant.id), add: [] });
    }
    for (const resourceId of OLD) give(resourceId);
    repo.createGrant({ scopeKind: 'employee', scopeId: employeeId, ...allow('shell') });
  });
  afterEach(() => ctx.close());

  const give = (resourceId: string, scopeId = companyId) =>
    repo.createGrant({ scopeKind: 'company', scopeId, ...allow(resourceId) });
  const all = () =>
    repo
      .listByCompany(companyId)
      .map(({ scopeKind, resourceId }) => `${scopeKind} ${resourceId}`)
      .sort();
  const idOf = (resourceId: string) => {
    const row = repo
      .listByCompany(companyId)
      .find((grant) => grant.scopeKind === 'company' && grant.resourceId === resourceId);
    if (!row) throw new Error(`no permission for ${resourceId}`);
    return row.id;
  };
  const swap = (): ChangeAuthorityGrantsRequest => ({
    companyId,
    remove: OLD.map(idOf),
    add: NEW.map(allow),
  });

  it('puts the new permissions in place of the old, and leaves the others alone', async () => {
    const removed = OLD.map(idOf);
    await api.authorityChange(swap());

    expect(all()).toEqual([
      'company filesystem.write',
      'company network',
      'company shell',
      'employee shell',
    ]);
    expect(
      bus.emit.mock.calls.map(([event]) => [event.type, event.companyId, event.payload.resourceId]),
    ).toEqual([
      ...OLD.map((id) => ['authority.grant.deleted', companyId, id]),
      ...NEW.map((id) => ['authority.grant.created', companyId, id]),
    ]);
    expect(bus.emit.mock.calls.slice(0, 2).map(([event]) => event.payload.grantId)).toEqual(
      removed,
    );
  });

  it.each([
    ...OLD.map((resourceId) => ['DELETE', 'OLD', resourceId]),
    ...NEW.map((resourceId) => ['INSERT', 'NEW', resourceId]),
  ])('keeps every old permission when the %s of %s.%s fails', async (write, row, resourceId) => {
    const before = all();
    const request = swap();
    ctx.db.run(
      sql.raw(
        `CREATE TRIGGER broken BEFORE ${write} ON authority_grants WHEN ${row}.resource_id = '${resourceId}'
         BEGIN SELECT RAISE(ABORT, 'disk full'); END`,
      ),
    );

    await expect(api.authorityChange(request)).rejects.toThrow();

    expect(all()).toEqual(before);
    expect(bus.emit).not.toHaveBeenCalled();
  });

  it('does not mind a permission that is gone, or one that is there already', async () => {
    const [first = ''] = OLD.map(idOf);
    repo.deleteGrant(first);
    await api.authorityChange({ companyId, remove: [first], add: [allow('vault.search')] });
    expect(all()).toEqual(['company vault.search', 'employee shell']);
    expect(bus.emit).not.toHaveBeenCalled();
  });

  it('refuses to touch a permission that is not the workspace’s own', async () => {
    const foreign = give('shell', otherId);
    const personal = repo
      .listForEmployee(companyId, employeeId)
      .find(({ scopeKind }) => scopeKind === 'employee');
    for (const id of [foreign, personal?.id ?? '']) {
      await expect(api.authorityChange({ ...swap(), remove: [id] })).rejects.toThrow(
        'not a permission of this workspace',
      );
    }
    expect(repo.getGrantById(foreign)).not.toBeNull();
    expect(all()).toHaveLength(3);
  });

  it.each([
    [{ companyId: '' }, 'companyId is required'],
    [{ remove: 'all' }, 'remove must be a list'],
    [{ remove: [3] }, 'remove must be a list'],
    [{ add: null }, 'add must be a list'],
    [{ add: [{ ...allow('shell'), resourceKind: 'planet' }] }, 'resourceKind'],
    [{ add: [allow(' ')] }, 'resourceId is required'],
    [{ add: [{ ...allow('shell'), permission: 'maybe' }] }, 'permission must be'],
  ])('refuses %j', async (wrong, message) => {
    await expect(
      api.authorityChange({ ...swap(), ...wrong } as ChangeAuthorityGrantsRequest),
    ).rejects.toThrow(message);
    expect(all()).toHaveLength(3);
  });
});
