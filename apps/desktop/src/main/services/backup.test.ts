/**
 * The backup lifecycle against real SQLite files and real folders: what a
 * backup holds, what a restore leaves behind, and what happens when either
 * goes wrong part way.
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UnfinishedRestoreError, applyPendingRestore } from './backup-restore.js';
import { createBackupService } from './backup.js';

/** Off from the moment the power fails until the computer is started again. */
const power = vi.hoisted(() => ({ renamesLeft: Number.POSITIVE_INFINITY }));
/** Paths that another program holds open, so they cannot be renamed. */
const inUse = vi.hoisted(() => new Set<unknown>());

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  const needsPower = (work: () => Promise<void>) =>
    power.renamesLeft > 0 ? work() : Promise.reject(new Error('power cut'));
  return {
    ...actual,
    rm: (...args: Parameters<typeof actual.rm>) => needsPower(() => actual.rm(...args)),
    rename: (...args: Parameters<typeof actual.rename>) =>
      needsPower(async () => {
        if (inUse.has(args[0])) throw new Error('EBUSY: the file is in use');
        await actual.rename(...args);
        power.renamesLeft -= 1;
      }),
  };
});

describe('BackupService create and restore', () => {
  let root: string;
  let paths: { dbPath: string; companiesBasePath: string; backupsDir: string };
  let live: Database.Database;
  const restartApp = vi.fn();

  const vaultFile = (name: string) => path.join(paths.companiesBasePath, 'acme', 'vault', name);
  const titles = (dbPath: string) => {
    const db = new Database(dbPath, { fileMustExist: true });
    const rows = db.prepare('select title from notes order by title').all() as { title: string }[];
    db.close();
    return rows.map((row) => row.title);
  };
  const service = () =>
    createBackupService({
      ...paths,
      appVersion: '0.0.0-test',
      snapshotDatabase: async (destination) => {
        await live.backup(destination);
      },
      countCompanies: () => 3,
      restartApp,
    });

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'team-x-backup-'));
    paths = {
      dbPath: path.join(root, 'team-x.sqlite'),
      companiesBasePath: path.join(root, 'companies'),
      backupsDir: path.join(root, 'backups'),
    };
    restartApp.mockReset();
    inUse.clear();
    live = new Database(paths.dbPath);
    live.pragma('journal_mode = WAL');
    live.exec("create table notes (title text); insert into notes values ('kept')");
    await fs.mkdir(path.dirname(vaultFile('')), { recursive: true });
    await fs.mkdir(path.join(paths.companiesBasePath, 'acme', 'vault', 'sub'), { recursive: true });
    await fs.writeFile(vaultFile('plan.md'), 'original');
    await fs.writeFile(vaultFile('sub/deep.md'), 'deep');
  });

  afterEach(async () => {
    if (live.open) live.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('copies rows that only the write-ahead log holds', async () => {
    const { backupPath } = await service().create();
    expect(titles(path.join(backupPath, 'team-x.sqlite'))).toEqual(['kept']);
  });

  it('counts files on disk and workspaces in the database', async () => {
    const { manifest } = await service().create();
    expect(manifest).toMatchObject({ companyCount: 3, fileCount: 2 });
    expect(manifest.totalSizeBytes).toBe(manifest.dbSizeBytes + 'original'.length + 'deep'.length);
  });

  it('backs up a workspace that has no files yet', async () => {
    await fs.rm(paths.companiesBasePath, { recursive: true });
    expect((await service().create()).manifest.fileCount).toBe(0);
  });

  it('is not stopped by a file that lies between the workspace folders', async () => {
    await fs.writeFile(path.join(paths.companiesBasePath, '.DS_Store'), 'finder');
    const backups = service();
    const { backupPath, manifest } = await backups.create();
    expect(manifest.fileCount).toBe(2);

    await fs.writeFile(path.join(backupPath, 'companies', '.DS_Store'), 'finder');
    await backups.restore(backupPath);
    live.close();
    expect(await applyPendingRestore(paths)).toBe(true);
    expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('original');
  });

  it('fails instead of leaving a partial backup in the list', async () => {
    const backups = service();
    vi.spyOn(live, 'backup').mockRejectedValue(new Error('disk full'));
    await expect(backups.create()).rejects.toThrow('disk full');
    expect(await backups.list()).toEqual([]);
  });

  it('leaves the running workspace alone until the app restarts', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    live.exec("insert into notes values ('later')");

    await backups.restore(backupPath);

    expect(restartApp).toHaveBeenCalledOnce();
    expect(live.prepare('select count(*) as n from notes').get()).toEqual({ n: 2 });
  });

  it('puts the backup in place on the next start', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    live.exec("insert into notes values ('later')");
    await fs.writeFile(vaultFile('plan.md'), 'changed');
    await fs.writeFile(vaultFile('new.md'), 'new');
    await backups.restore(backupPath);
    live.close();

    expect(await applyPendingRestore(paths)).toBe(true);

    expect(titles(paths.dbPath)).toEqual(['kept']);
    expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('original');
    expect(await fs.readFile(vaultFile('sub/deep.md'), 'utf-8')).toBe('deep');
    await expect(fs.access(vaultFile('new.md'))).rejects.toThrow();
    expect(await applyPendingRestore(paths)).toBe(false);
    expect((await fs.readdir(root)).sort()).toEqual(['backups', 'companies', 'team-x.sqlite']);
    expect(await fs.readdir(path.join(paths.companiesBasePath, 'acme'))).toEqual(['vault']);
  });

  it('does not mix the old write-ahead log into the restored database', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    live.exec("insert into notes values ('later')");
    await backups.restore(backupPath);
    // A crash leaves the log behind; a clean close would have folded it in.
    const log = await fs.readFile(`${paths.dbPath}-wal`);
    live.close();
    await fs.writeFile(`${paths.dbPath}-wal`, log);

    await applyPendingRestore(paths);

    expect(titles(paths.dbPath)).toEqual(['kept']);
  });

  it('reads older backups that carry their own write-ahead log', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    const copy = path.join(backupPath, 'team-x.sqlite');
    live.pragma('wal_checkpoint(TRUNCATE)');
    live.exec("insert into notes values ('in the log')");
    await fs.copyFile(paths.dbPath, copy);
    await fs.copyFile(`${paths.dbPath}-wal`, `${copy}-wal`);
    await backups.restore(backupPath);
    live.close();

    await applyPendingRestore(paths);

    expect(titles(paths.dbPath)).toEqual(['in the log', 'kept']);
  });

  it('refuses a folder that is not a backup', async () => {
    const folder = path.join(root, 'holiday');
    await fs.mkdir(folder);
    await expect(service().restore(folder)).rejects.toThrow('not a Team-X backup');
    expect(restartApp).not.toHaveBeenCalled();
  });

  it('refuses a backup whose database is not a database', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    await fs.writeFile(path.join(backupPath, 'team-x.sqlite'), 'not a database');
    await expect(backups.restore(backupPath)).rejects.toThrow('database is damaged');
    expect(restartApp).not.toHaveBeenCalled();
  });

  it('keeps everything as it was when the backup turns out to be damaged', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    await backups.restore(backupPath);
    live.close();
    const copy = path.join(backupPath, 'team-x.sqlite');
    const bytes = await fs.readFile(copy);
    await fs.writeFile(copy, bytes.fill(0xff, 100));
    await fs.writeFile(vaultFile('plan.md'), 'changed');

    await expect(applyPendingRestore(paths)).rejects.toThrow();

    expect(titles(paths.dbPath)).toEqual(['kept']);
    expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('changed');
    // One attempt per request: the next start must not trip over it again.
    expect(await applyPendingRestore(paths)).toBe(false);
  });

  describe('when a file in use stops the swap and the way back', () => {
    let backupPath: string;

    beforeEach(async () => {
      const backups = service();
      ({ backupPath } = await backups.create());
      live.exec("insert into notes values ('later')");
      await fs.writeFile(vaultFile('plan.md'), 'changed');
      await backups.restore(backupPath);
      live.close();

      inUse.add(path.dirname(vaultFile('plan.md')));
      inUse.add(`${paths.dbPath}.previous`);
      await expect(applyPendingRestore(paths)).rejects.toThrow(UnfinishedRestoreError);
    });

    it('tries again on every start until the files are free', async () => {
      await expect(applyPendingRestore(paths)).rejects.toThrow(UnfinishedRestoreError);
      inUse.clear();

      expect(await applyPendingRestore(paths)).toBe(true);

      expect(titles(paths.dbPath)).toEqual(['kept']);
      expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('original');
    });

    it('still has the workspace when the backup is gone by then', async () => {
      inUse.clear();
      await fs.rm(backupPath, { recursive: true });

      await expect(applyPendingRestore(paths)).rejects.toThrow('ENOENT');

      expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
      expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('changed');
      expect(await applyPendingRestore(paths)).toBe(false);
    });
  });

  it('gives up after one try when everything could be put back', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    await fs.writeFile(vaultFile('plan.md'), 'changed');
    await backups.restore(backupPath);
    live.close();
    inUse.add(path.dirname(vaultFile('plan.md')));

    await expect(applyPendingRestore(paths)).rejects.toThrow('EBUSY');

    expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('changed');
    expect(await applyPendingRestore(paths)).toBe(false);
  });

  describe('when the power fails while the files are being swapped', () => {
    let backupPath: string;

    /** The swap is four renames: the database out and in, then the files out and in. */
    const failAfter = async (renames: number) => {
      const backups = service();
      ({ backupPath } = await backups.create());
      live.exec("insert into notes values ('later')");
      await fs.writeFile(vaultFile('plan.md'), 'changed');
      await backups.restore(backupPath);
      live.close();

      power.renamesLeft = renames;
      await expect(applyPendingRestore(paths)).rejects.toThrow('power cut');
      power.renamesLeft = Number.POSITIVE_INFINITY;
    };

    it.each([1, 2, 3, 4])('finishes on the next start, after %i renames', async (renames) => {
      await failAfter(renames);

      expect(await applyPendingRestore(paths)).toBe(true);

      expect(titles(paths.dbPath)).toEqual(['kept']);
      expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('original');
      expect((await fs.readdir(root)).sort()).toEqual(['backups', 'companies', 'team-x.sqlite']);
      expect(await fs.readdir(path.join(paths.companiesBasePath, 'acme'))).toEqual(['vault']);
    });

    it.each([1, 2, 3, 4])(
      'keeps the workspace when the backup is gone by then, after %i renames',
      async (renames) => {
        await failAfter(renames);
        await fs.rm(backupPath, { recursive: true });

        await expect(applyPendingRestore(paths)).rejects.toThrow();

        expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
        expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('changed');
      },
    );
  });
});

describe('BackupService.delete', () => {
  let tempRoot: string;
  let backupsDir: string;
  let outsideDir: string;
  let service: ReturnType<typeof createBackupService>;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'team-x-backup-delete-'));
    backupsDir = path.join(tempRoot, 'backups');
    outsideDir = path.join(tempRoot, 'outside-the-jail');
    await fs.mkdir(backupsDir, { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });

    service = createBackupService({
      dbPath: path.join(tempRoot, 'team-x.sqlite'),
      companiesBasePath: path.join(tempRoot, 'companies'),
      backupsDir,
      appVersion: '0.0.0-test',
      snapshotDatabase: () => Promise.resolve(),
      countCompanies: () => 0,
      restartApp: vi.fn(),
    });
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('removes an existing backup directory inside the backups jail', async () => {
    const target = path.join(backupsDir, 'backup-2026-05-07T12-00-00');
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(target, 'manifest.json'), '{"version":"1"}');
    await fs.writeFile(path.join(target, 'team-x.sqlite'), 'fake db bytes');

    const result = await service.delete(target);

    expect(result.deletedPath).toBe(path.resolve(target));
    await expect(fs.access(target)).rejects.toThrow();
  });

  it('treats a missing path as a successful idempotent delete (no throw)', async () => {
    const target = path.join(backupsDir, 'never-existed');
    const result = await service.delete(target);
    expect(result.deletedPath).toBe(path.resolve(target));
  });

  it('refuses to delete a path outside the backups directory', async () => {
    await expect(service.delete(outsideDir)).rejects.toThrow(/refusing to delete path outside/);
    // Outside dir must still exist — the guard fired before any rm.
    await expect(fs.access(outsideDir)).resolves.toBeUndefined();
  });

  it('refuses to delete via a `..` traversal that escapes the jail', async () => {
    const traversal = path.join(backupsDir, '..', 'outside-the-jail');
    await expect(service.delete(traversal)).rejects.toThrow(/refusing to delete path outside/);
    await expect(fs.access(outsideDir)).resolves.toBeUndefined();
  });

  it('refuses to delete the backups directory itself (relative is empty)', async () => {
    await expect(service.delete(backupsDir)).rejects.toThrow(/refusing to delete path outside/);
    await expect(fs.access(backupsDir)).resolves.toBeUndefined();
  });

  it('refuses an empty backupPath', async () => {
    await expect(service.delete('')).rejects.toThrow(/backupPath is required/);
  });
});
