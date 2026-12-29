/**
 * What the people of a new workspace may do, in each way a workspace is made, against the native
 * driver. Imports and templates are in company-portability-import.test.ts.
 */

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SAFE_LEVEL_GRANTS } from '@team-x/shared-types';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCompaniesRepo } from './db/repos/companies.js';
import { createEmployeesRepo } from './db/repos/employees.js';
import {
  createAuthorityRepo,
  createExtensionsRepo,
  createSkillAssignmentsRepo,
} from './db/repos/extensions.js';
import * as schema from './db/schema.js';
import { seedIfEmpty } from './db/seed.js';
import { migrationsFolder } from './db/test-helpers.js';
import { createIpcHandlers } from './ipc/handlers.js';
import { createAuthorityResolverService } from './services/authority-resolver-service.js';
import { createBenchmarkContextFactory } from './services/autonomy-benchmark-memory-context.js';
import { toolRefusal } from './services/tool-permissions.js';
import { makeHandlerDeps } from './test-utils/handler-deps.js';

const rolePacksRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../..',
  'role-packs/strategia-official/roles',
);

let raw: Database.Database;
let app: ReturnType<typeof openApp>;

beforeEach(() => {
  raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  app = openApp();
});
afterEach(() => {
  if (raw.open) raw.close();
});

function openApp() {
  const db = drizzle(raw, { schema });
  migrate(db, { migrationsFolder });
  return {
    db,
    companiesRepo: createCompaniesRepo(db),
    employeesRepo: createEmployeesRepo(db),
    extensionsRepo: createExtensionsRepo(db),
    skillAssignmentsRepo: createSkillAssignmentsRepo(db),
    authorityRepo: createAuthorityRepo(db),
  };
}

const firstStart = () =>
  seedIfEmpty(app.db, {
    rolePacksRoot,
    company: { name: 'Strategia-X', slug: 'strategia-x' },
    assignments: [
      { roleFile: 'officer/ceo.md', displayName: 'Iris', displayTitle: 'CEO' },
      {
        roleFile: 'ic/senior-fullstack-engineer.md',
        displayName: 'Mateo',
        displayTitle: 'Engineer',
      },
    ],
  });

const workspaceSwitcher = () =>
  createIpcHandlers(
    makeHandlerDeps({
      companiesRepo: app.companiesRepo,
      bus: { emit: () => undefined },
      ensureSystemForCompany: () => ({
        agentEmployeeId: 'agent',
        copilotEmployeeId: 'copilot',
        agentCreated: true,
        copilotCreated: true,
      }),
    }),
  ).companiesCreate({ name: 'Acme', slug: 'acme' });

const benchmark = () =>
  createBenchmarkContextFactory(() => ({ db: app.db, close: () => undefined }))({
    runtimeKind: 'teamx-internal',
    scenarioId: 'race-for-one-ticket',
    mode: 'control-plane-simulated',
  });

const stored = (companyId: string) =>
  app.authorityRepo
    .listByCompany(companyId)
    .map(({ scopeKind, scopeId, resourceKind, resourceId, permission }) => ({
      scopeKind,
      scopeId,
      resourceKind,
      resourceId,
      permission,
    }));

describe('a new workspace starts on the Safe level', () => {
  it.each([
    ['at the first start', firstStart],
    ['from the workspace switcher', workspaceSwitcher],
    ['in the benchmark', benchmark],
  ])('%s, with each permission stored once', async (_way, make) => {
    await make();
    const [company, ...others] = app.companiesRepo.list();
    expect(others).toEqual([]);
    const scopeId = company?.id ?? '';
    expect(stored(scopeId)).toEqual(
      SAFE_LEVEL_GRANTS.map((safe) => ({
        ...safe,
        scopeKind: 'company',
        scopeId,
        permission: 'allow',
      })),
    );
  });

  it('so nobody has the shell or writes files until a person allows it', () => {
    const { companyId = '', employeeIds = [] } = firstStart() ?? {};
    const refusals = (employeeId: string) => {
      const { toolsAllowed: allowed, toolsDenied: denied } = createAuthorityResolverService(
        app,
      ).resolveEmployee(companyId, employeeId);
      return ['shell', 'write_file', 'read_file'].map((toolName) =>
        toolRefusal({ toolName }, { allowed, denied }),
      );
    };
    const [ceo = '', engineer = ''] = employeeIds;
    // The role of the CEO keeps writing files to the others, on every level.
    expect(refusals(ceo)).toEqual(['not-allowlisted', 'explicit-deny', null]);
    expect(refusals(engineer)).toEqual(['not-allowlisted', 'not-allowlisted', null]);

    for (const resourceId of ['shell', 'filesystem.write']) {
      app.authorityRepo.createGrant({
        scopeKind: 'company',
        scopeId: companyId,
        resourceKind: 'capability',
        resourceId,
        permission: 'allow',
      });
    }
    expect(refusals(ceo)).toEqual([null, 'explicit-deny', null]);
    expect(refusals(engineer)).toEqual([null, null, null]);
  });

  it.each([
    ['at the first start', firstStart],
    ['from the workspace switcher', workspaceSwitcher],
  ])('or not at all, when a permission cannot be written %s', async (_way, make) => {
    raw.exec(`CREATE TRIGGER full BEFORE INSERT ON authority_grants
      WHEN NEW.resource_kind = 'path' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    await expect((async () => make())()).rejects.toThrow('disk full');
    expect(app.companiesRepo.list()).toEqual([]);
    expect(raw.prepare('SELECT count(*) AS n FROM authority_grants').get()).toEqual({ n: 0 });
  });
});

it('leaves a workspace from before as it is, also at the next start', () => {
  raw
    .prepare(
      `INSERT INTO companies (id, name, slug, created_at, settings_json, theme, status)
       VALUES ('old', 'Old', 'old', 1, '{}', 'dark', 'running')`,
    )
    .run();
  expect(firstStart()).toBeNull();
  expect(stored('old')).toEqual([]);
});
