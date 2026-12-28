import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { dialog } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';

import { newestMigrationTime } from '../db/migrate.js';
import { migrationsFolder } from '../db/test-helpers.js';
import { UnfinishedRestoreError, applyPendingRestore } from '../services/backup-restore.js';
import { present } from '../test-utils/present.js';

import { finishPendingRestore } from './pending-restore.js';

vi.mock('electron', () => ({
  app: { getPath: () => '/user-data' },
  dialog: { showErrorBox: vi.fn() },
}));
vi.mock('../db/paths.js', () => ({ dbPath: () => '/user-data/team-x.sqlite' }));
vi.mock('./paths.js', () => ({ resolveMigrationsFolder: () => migrationsFolder }));
vi.mock('../services/backup-restore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/backup-restore.js')>()),
  applyPendingRestore: vi.fn(),
}));

const outcome = vi.mocked(applyPendingRestore);
const showErrorBox = vi.mocked(dialog.showErrorBox);

afterEach(() => vi.clearAllMocks());

it('starts with the old data, and says so, when a backup cannot be restored', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  outcome.mockRejectedValue(new Error('The backup is damaged.'));
  await finishPendingRestore();
  expect(showErrorBox).toHaveBeenCalledWith(
    'The backup was not restored',
    expect.stringContaining('Your workspaces are as they were before.'),
  );
});

it('names the files that a restored workspace lists and nobody has', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  outcome.mockImplementation(async (_paths, _migrations, reportMissing) => {
    for (let count = 1; count <= 12; count += 1) {
      reportMissing({ slug: 'acme', path: `ab/plan-${count}.md` });
    }
    return true;
  });
  await finishPendingRestore();
  const [title, text] = present(showErrorBox.mock.lastCall);
  expect(title).toBe('The backup was restored without 12 files');
  expect(text).toContain('acme: ab/plan-1.md');
  expect(text).toContain('acme: ab/plan-10.md');
  expect(text).not.toContain('plan-11.md');
  expect(text).toContain('and 2 more');
});

it('says nothing when the whole backup was restored', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  outcome.mockResolvedValue(true);
  await finishPendingRestore();
  expect(showErrorBox).not.toHaveBeenCalled();
});

it('knows the migrations of this version, and runs them on a restored database', async () => {
  outcome.mockResolvedValue(false);
  await finishPendingRestore();
  const migrations = present(outcome.mock.lastCall)[1];
  expect(migrations.newest()).toBe(newestMigrationTime(migrationsFolder));

  const folder = await mkdtemp(join(tmpdir(), 'team-x-upgrade-'));
  const file = join(folder, 'old.sqlite');
  migrations.run(file);
  const db = new Database(file, { fileMustExist: true });
  const { newest } = db
    .prepare('select max(created_at) as newest from __drizzle_migrations')
    .get() as { newest: number };
  db.close();
  await rm(folder, { recursive: true });
  expect(newest).toBe(migrations.newest());
});

it('does not start on data that is only half in place', async () => {
  outcome.mockRejectedValue(new UnfinishedRestoreError(new Error('EBUSY')));
  await expect(finishPendingRestore()).rejects.toThrow('start Team-X again');
  expect(showErrorBox).not.toHaveBeenCalled();
});
