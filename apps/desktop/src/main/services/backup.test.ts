/**
 * The backup lifecycle against real SQLite files and real folders: what a
 * backup holds, what a restore leaves behind, and what happens when either
 * goes wrong part way.
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type AppMigrations,
  UnfinishedRestoreError,
  applyPendingRestore,
} from './backup-restore.js';
import { createBackupService } from './backup.js';

/** Off from the moment the power fails until the computer is started again. */
const power = vi.hoisted(() => ({ renamesLeft: Number.POSITIVE_INFINITY }));
/** Paths that another program holds open, so they cannot be renamed, replaced or removed. */
const inUse = vi.hoisted(() => new Set<unknown>());
/** Paths that can be renamed and replaced, but not removed. */
const undeletable = vi.hoisted(() => new Set<unknown>());
const unreadable = vi.hoisted(() => new Set<unknown>());

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  const needsPower = (work: () => Promise<void>) =>
    power.renamesLeft > 0 ? work() : Promise.reject(new Error('power cut'));
  const refuseIfHeld = async (name: unknown, held: ReadonlySet<unknown>) => {
    const isThere = await actual.stat(name as string).then(
      () => true,
      () => false,
    );
    if (isThere && held.has(name)) throw new Error('EBUSY: the file is in use');
  };
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      await refuseIfHeld(args[0], unreadable);
      return actual.readFile(...args);
    },
    rm: (...args: Parameters<typeof actual.rm>) =>
      needsPower(async () => {
        await refuseIfHeld(args[0], inUse);
        await refuseIfHeld(args[0], undeletable);
        await actual.rm(...args);
      }),
    rename: (...args: Parameters<typeof actual.rename>) =>
      needsPower(async () => {
        await refuseIfHeld(args[0], inUse);
        await refuseIfHeld(args[1], inUse);
        await actual.rename(...args);
        power.renamesLeft -= 1;
      }),
  };
});

/** The newest migration this version of the app knows. */
const NEWEST_MIGRATION = 200;

const SCHEMA = `
  create table __drizzle_migrations (hash text, created_at numeric);
  insert into __drizzle_migrations values ('first', 100), ('second', 200);
  create table companies (id text primary key, slug text);
  create table file_vault (company_id text, vault_path text, sha256 text, size_bytes integer);
  create table notes (title text);
  insert into companies values ('acme-id', 'acme');
  insert into notes values ('kept');
`;

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex');

describe('BackupService create and restore', () => {
  let root: string;
  let paths: { dbPath: string; companiesBasePath: string; backupsDir: string };
  let live: Database.Database;
  const restartApp = vi.fn();

  const vaultFile = (name: string, slug = 'acme') =>
    path.join(paths.companiesBasePath, slug, 'vault', name);
  const listInDatabase = (name: string, content: string) =>
    live
      .prepare('insert into file_vault values (?, ?, ?, ?)')
      .run('acme-id', path.normalize(name), sha256(content), content.length);
  /** Puts a file in the vault the way the vault service does: on disk first, then in the database. */
  const addFile = async (name: string, content: string) => {
    await fs.mkdir(path.dirname(vaultFile(name)), { recursive: true });
    await fs.writeFile(vaultFile(name), content);
    listInDatabase(name, content);
  };
  /** Takes it out again: from the database first, then from disk. */
  const removeFile = async (name: string) => {
    live.prepare('delete from file_vault where vault_path = ?').run(path.normalize(name));
    await fs.rm(vaultFile(name));
  };
  const read = (file: string) => fs.readFile(file, 'utf-8');
  const migrations: AppMigrations = { newest: () => NEWEST_MIGRATION, run: () => undefined };
  const applyRestore = (over: Partial<AppMigrations> = {}, reportMissing = vi.fn()) =>
    applyPendingRestore(paths, { ...migrations, ...over }, reportMissing);
  const titles = (dbPath: string) => {
    const db = new Database(dbPath, { fileMustExist: true });
    const rows = db.prepare('select title from notes order by title').all() as { title: string }[];
    db.close();
    return rows.map((row) => row.title);
  };
  const service = (
    snapshotDatabase = async (destination: string) => {
      await live.backup(destination);
    },
  ) =>
    createBackupService({
      ...paths,
      appVersion: '0.0.0-test',
      snapshotDatabase,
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
    undeletable.clear();
    unreadable.clear();
    live = new Database(paths.dbPath);
    live.pragma('journal_mode = WAL');
    live.exec(SCHEMA);
    await addFile('plan.md', 'original');
    await addFile('sub/deep.md', 'deep');
  });

  afterEach(async () => {
    if (live.open) live.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  /** Rewrites the manifest as the app did before 2026-12: counts and sizes, but no list of files. */
  const makeVersion1 = async (backupPath: string) => {
    const file = path.join(backupPath, 'manifest.json');
    const { vaults: _vaults, dbSha256: _dbSha256, ...manifest } = JSON.parse(await read(file));
    const dbSizeBytes = (await fs.stat(path.join(backupPath, 'team-x.sqlite'))).size;
    const totalSizeBytes = manifest.totalSizeBytes - manifest.dbSizeBytes + dbSizeBytes;
    await fs.writeFile(
      file,
      JSON.stringify({ ...manifest, version: '1', dbSizeBytes, totalSizeBytes }),
    );
  };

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
    expect(await applyRestore()).toBe(true);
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

    expect(await applyRestore()).toBe(true);

    expect(titles(paths.dbPath)).toEqual(['kept']);
    expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('original');
    expect(await fs.readFile(vaultFile('sub/deep.md'), 'utf-8')).toBe('deep');
    await expect(fs.access(vaultFile('new.md'))).rejects.toThrow();
    expect(await applyRestore()).toBe(false);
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

    await applyRestore();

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
    await makeVersion1(backupPath);
    await backups.restore(backupPath);
    live.close();

    await applyRestore();

    expect(titles(paths.dbPath)).toEqual(['in the log', 'kept']);
  });

  it('leaves out a write-ahead log that was put next to a finished backup', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    const copy = path.join(backupPath, 'team-x.sqlite');
    const later = path.join(root, 'later.sqlite');
    await fs.copyFile(copy, later);
    const db = new Database(later);
    db.exec("insert into notes values ('from another day')");
    await fs.copyFile(`${later}-wal`, `${copy}-wal`);
    db.close();
    await fs.rm(later);
    await backups.restore(backupPath);
    live.close();

    expect(await applyRestore()).toBe(true);

    expect(titles(paths.dbPath)).toEqual(['kept']);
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
    await expect(backups.restore(backupPath)).rejects.toThrow('not complete');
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

    await expect(applyRestore()).rejects.toThrow();

    expect(titles(paths.dbPath)).toEqual(['kept']);
    expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('changed');
    // One attempt per request: the next start must not trip over it again.
    expect(await applyRestore()).toBe(false);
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
      await expect(applyRestore()).rejects.toThrow(UnfinishedRestoreError);
    });

    it('tries again on every start until the files are free', async () => {
      await expect(applyRestore()).rejects.toThrow(UnfinishedRestoreError);
      inUse.clear();

      expect(await applyRestore()).toBe(true);

      expect(titles(paths.dbPath)).toEqual(['kept']);
      expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('original');
    });

    it('still has the workspace when the backup is gone by then', async () => {
      inUse.clear();
      await fs.rm(backupPath, { recursive: true });

      await expect(applyRestore()).rejects.toThrow('not a Team-X backup');

      expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
      expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('changed');
      expect(await applyRestore()).toBe(false);
    });
  });

  it('gives up after one try when everything could be put back', async () => {
    const backups = service();
    const { backupPath } = await backups.create();
    await fs.writeFile(vaultFile('plan.md'), 'changed');
    await backups.restore(backupPath);
    live.close();
    inUse.add(path.dirname(vaultFile('plan.md')));

    await expect(applyRestore()).rejects.toThrow('EBUSY');

    expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('changed');
    expect(await applyRestore()).toBe(false);
  });

  it('lists every vault in the manifest, but does not hand the list on', async () => {
    await fs.mkdir(path.dirname(vaultFile('', 'empty')), { recursive: true });
    const { backupPath, manifest } = await service().create();
    expect(manifest).not.toHaveProperty('vaults');
    expect((await service().list())[0]?.manifest).toEqual(manifest);
    expect(JSON.parse(await read(path.join(backupPath, 'manifest.json')))).toMatchObject({
      version: '2',
      vaults: [
        {
          slug: 'acme',
          files: [
            { path: 'plan.md', sizeBytes: 8, sha256: sha256('original') },
            { path: 'sub/deep.md', sizeBytes: 4, sha256: sha256('deep') },
          ],
        },
        { slug: 'empty', files: [] },
      ],
    });
  });

  describe('when files change while the backup runs', () => {
    /** The names and hashes the backup's database lists, next to those it holds. */
    const compare = async (backupPath: string) => {
      const db = new Database(path.join(backupPath, 'team-x.sqlite'), { fileMustExist: true });
      const rows = db.prepare('select vault_path, sha256 from file_vault').all() as {
        vault_path: string;
        sha256: string;
      }[];
      db.close();
      const held = async (name: string) => {
        const file = path.join(backupPath, 'companies', 'acme', 'vault', name);
        return fs.readFile(file, 'utf-8').then(sha256, () => 'missing');
      };
      return {
        listed: rows.map((row) => [row.vault_path, row.sha256]),
        held: await Promise.all(
          rows.map(async (row) => [row.vault_path, await held(row.vault_path)]),
        ),
      };
    };

    it('holds a file that was added just before the database was copied', async () => {
      const { backupPath } = await service(async (destination) => {
        if (live.prepare('select 1 from file_vault where vault_path = ?').get('late.md') == null) {
          await addFile('late.md', 'late');
        }
        await live.backup(destination);
      }).create();

      const { listed, held } = await compare(backupPath);
      expect(listed).toHaveLength(3);
      expect(held).toEqual(listed);
    });

    it('does not list a file that was removed before it could be copied', async () => {
      let isFirst = true;
      const { backupPath } = await service(async (destination) => {
        if (isFirst) await addFile('brief.md', 'brief');
        await live.backup(destination);
        if (isFirst) await removeFile('brief.md');
        isFirst = false;
      }).create();

      const { listed, held } = await compare(backupPath);
      expect(listed).toHaveLength(2);
      expect(held).toEqual(listed);
    });

    it('holds the whole of a file that was still being written at first', async () => {
      await fs.writeFile(vaultFile('large.md'), 'the first ha');
      let isFirst = true;
      const { backupPath } = await service(async (destination) => {
        if (isFirst) await addFile('large.md', 'the first half and the second');
        isFirst = false;
        await live.backup(destination);
      }).create();

      const { listed, held } = await compare(backupPath);
      expect(listed).toHaveLength(3);
      expect(held).toEqual(listed);
    });

    it('still makes a backup when a file has long been gone from the disk', async () => {
      await fs.rm(vaultFile('plan.md'));
      const backups = service();
      const { backupPath, manifest } = await backups.create();
      expect(manifest.fileCount).toBe(1);

      await backups.restore(backupPath);
      live.close();
      expect(await applyRestore()).toBe(true);
      expect(await read(vaultFile('sub/deep.md'))).toBe('deep');
    });
  });

  describe('when the backup is not complete', () => {
    let backupPath: string;
    const backupFile = (name: string) => path.join(backupPath, 'companies', 'acme', 'vault', name);

    beforeEach(async () => {
      ({ backupPath } = await service().create());
      live.exec("insert into notes values ('later')");
    });

    const expectUntouched = async () => {
      expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
      expect(await read(vaultFile('plan.md'))).toBe('original');
      expect(await read(vaultFile('sub/deep.md'))).toBe('deep');
      expect(await applyRestore()).toBe(false);
    };

    const damage: Array<[string, () => Promise<void>]> = [
      ['a file is missing', () => fs.rm(backupFile('plan.md'))],
      ['a folder is missing', () => fs.rm(backupFile('sub'), { recursive: true })],
      [
        'every file is missing',
        () => fs.rm(path.join(backupPath, 'companies'), { recursive: true }),
      ],
      ['a file is cut short', () => fs.truncate(backupFile('plan.md'), 3)],
      [
        'the database is cut short',
        () => fs.truncate(path.join(backupPath, 'team-x.sqlite'), 4096),
      ],
    ];

    describe.each([
      ['a backup', async () => undefined],
      ['a backup from an older version', () => makeVersion1(backupPath)],
    ])('%s', (_name, prepare) => {
      beforeEach(prepare);

      it.each(damage)('is refused before the restart when %s', async (_what, harm) => {
        await harm();
        await expect(service().restore(backupPath)).rejects.toThrow('not complete');
        expect(restartApp).not.toHaveBeenCalled();
        live.close();
        await expectUntouched();
      });

      it.each(damage)('changes nothing when %s after the restart', async (_what, harm) => {
        await service().restore(backupPath);
        live.close();
        await harm();
        await expect(applyRestore()).rejects.toThrow('not complete');
        await expectUntouched();
      });

      it('changes nothing when a file holds something else of the same size', async () => {
        await fs.writeFile(backupFile('plan.md'), 'tampered');
        await service().restore(backupPath);
        live.close();
        await expect(applyRestore()).rejects.toThrow('plan.md');
        await expectUntouched();
      });
    });

    describe('and its list of files does not say so', () => {
      interface Listed {
        fileCount: number;
        totalSizeBytes: number;
        vaults: Array<{ files: Array<{ path: string; sizeBytes: number }> }>;
      }
      const editManifest = async (change: (manifest: Listed) => void) => {
        const file = path.join(backupPath, 'manifest.json');
        const manifest = JSON.parse(await read(file)) as Listed;
        change(manifest);
        await fs.writeFile(file, JSON.stringify(manifest));
      };
      const listOf = (manifest: Listed) => manifest.vaults[0]?.files ?? [];
      const harm: Array<[string, (manifest: Listed) => void]> = [
        ['leaves a file out', (manifest) => void listOf(manifest).shift()],
        ['leaves every file out', (manifest) => void manifest.vaults.splice(0)],
        [
          'has one file twice instead of two',
          (manifest) => {
            const files = listOf(manifest);
            const twice = files[0] as Listed['vaults'][0]['files'][0];
            manifest.totalSizeBytes += twice.sizeBytes - (files[1]?.sizeBytes ?? 0);
            files[1] = twice;
          },
        ],
      ];

      it.each(harm)('is refused before the restart when it %s', async (_what, change) => {
        await editManifest(change);
        await expect(service().restore(backupPath)).rejects.toThrow('not complete');
        expect(restartApp).not.toHaveBeenCalled();
        live.close();
        await expectUntouched();
      });

      it.each(harm)('changes nothing when it %s after the restart', async (_what, change) => {
        await service().restore(backupPath);
        live.close();
        await editManifest(change);
        await expect(applyRestore()).rejects.toThrow('not complete');
        await expectUntouched();
      });

      it('changes nothing when only the database still knows of the file', async () => {
        await editManifest((manifest) => {
          const [left] = listOf(manifest).splice(0, 1);
          manifest.fileCount -= 1;
          manifest.totalSizeBytes -= left?.sizeBytes ?? 0;
        });
        await service().restore(backupPath);
        live.close();
        await expect(applyRestore()).rejects.toThrow('plan.md');
        await expectUntouched();
      });
    });

    it('is refused when a newer version of the app made it', async () => {
      const file = path.join(backupPath, 'manifest.json');
      await fs.writeFile(file, JSON.stringify({ ...JSON.parse(await read(file)), version: '3' }));
      await expect(service().restore(backupPath)).rejects.toThrow('newer version of Team-X');
    });

    it.each(['../../../outside.md', '/outside.md', 'C:\\outside.md', '..\\outside.md'])(
      'is refused when its list of files leads out of the vault: %s',
      async (name) => {
        const file = path.join(backupPath, 'manifest.json');
        const manifest = JSON.parse(await read(file));
        manifest.vaults[0].files[0].path = name;
        await fs.writeFile(file, JSON.stringify(manifest));
        await expect(service().restore(backupPath)).rejects.toThrow(
          /not a Team-X backup|not complete/,
        );
      },
    );
  });

  it.each([
    [
      'a newer version of the app',
      'insert into __drizzle_migrations values (0, 300)',
      'newer version',
    ],
    ['another program', 'drop table __drizzle_migrations', 'not a Team-X database'],
  ])('changes nothing when the database is from %s', async (_name, change, reason) => {
    live.exec(change);
    const { backupPath } = await service().create();
    live.exec("insert into notes values ('later')");
    await service().restore(backupPath);
    live.close();

    await expect(applyRestore()).rejects.toThrow(reason);

    expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
  });

  describe('the upgrade of an older database', () => {
    beforeEach(async () => {
      const { backupPath } = await service().create();
      live.exec("insert into notes values ('later')");
      await service().restore(backupPath);
      live.close();
    });

    const failing = () => {
      throw new Error('the upgrade failed');
    };

    it('is done before anything is replaced', async () => {
      const run = vi.fn((file: string) => {
        expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
        const db = new Database(file, { fileMustExist: true });
        db.exec("insert into notes values ('upgraded')");
        db.close();
      });
      expect(await applyRestore({ run })).toBe(true);
      expect(run).toHaveBeenCalledOnce();
      expect(titles(paths.dbPath)).toEqual(['kept', 'upgraded']);
    });

    it.each(['run', 'newest'])('leaves everything as it was when it fails: %s', async (step) => {
      await expect(applyRestore({ [step]: failing })).rejects.toThrow('the upgrade failed');
      expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
      expect(await applyRestore()).toBe(false);
    });
  });

  describe('a file that cannot be written to', () => {
    it.each([
      ['the vault', () => vaultFile('plan.md')],
      ['the backup', (backup: string) => path.join(backup, 'companies/acme/vault/plan.md')],
    ])('is restored when it is in %s', async (_where, find) => {
      await fs.chmod(vaultFile('plan.md'), 0o444);
      const { backupPath } = await service().create();
      await fs.chmod(find(backupPath), 0o444);
      await service().restore(backupPath);
      live.close();
      expect(await applyRestore()).toBe(true);
      expect(await read(vaultFile('plan.md'))).toBe('original');
    });

    it('is copied again when it changed during the backup', async () => {
      await fs.chmod(vaultFile('plan.md'), 0o444);
      const { backupPath } = await service(async (destination) => {
        await fs.rm(vaultFile('plan.md'), { force: true });
        await fs.writeFile(vaultFile('plan.md'), 'changed');
        live
          .prepare('update file_vault set sha256 = ? where vault_path = ?')
          .run(sha256('changed'), 'plan.md');
        await live.backup(destination);
      }).create();
      expect(await read(path.join(backupPath, 'companies/acme/vault/plan.md'))).toBe('changed');
    });
  });

  describe('a file that the database lists by two names', () => {
    const backupTwice = async (name: string) => {
      listInDatabase(name, 'original');
      const { backupPath } = await service().create();
      await service().restore(backupPath);
      live.close();
      return JSON.parse(await read(path.join(backupPath, 'manifest.json')));
    };

    it('is there by both after the restore', async () => {
      await backupTwice('same.md');
      expect(await applyRestore()).toBe(true);
      expect(await read(vaultFile('plan.md'))).toBe('original');
      expect(await read(vaultFile('same.md'))).toBe('original');
    });

    // Where letter case does not count, both names find the one file. Where it does, only one would.
    it('is listed once in the backup', async () => {
      const manifest = await backupTwice('PLAN.md');
      expect(manifest.vaults[0].files.map((file: { path: string }) => file.path)).toEqual([
        'plan.md',
        'sub/deep.md',
      ]);
    });
  });

  it('leaves the files of a file manager and unfinished uploads out of a backup', async () => {
    await fs.writeFile(vaultFile('.DS_Store'), 'finder');
    await fs.writeFile(vaultFile('.upload-4f1c'), 'half a file that is being added');
    const { backupPath } = await service().create();
    expect(await fs.readdir(path.join(backupPath, 'companies/acme/vault'))).toEqual([
      'plan.md',
      'sub',
    ]);
  });

  it('does not miss the files of a file manager in a backup that lists them', async () => {
    const { backupPath } = await service().create();
    const file = path.join(backupPath, 'manifest.json');
    const manifest = JSON.parse(await read(file));
    manifest.vaults[0].files.push({ path: 'sub/.DS_Store', sizeBytes: 6, sha256: 'other' });
    manifest.fileCount += 1;
    manifest.totalSizeBytes += 6;
    await fs.writeFile(file, JSON.stringify(manifest));
    await service().restore(backupPath);
    live.close();
    expect(await applyRestore()).toBe(true);
  });

  describe('an older backup that counted a file of the file manager', () => {
    let backupPath: string;
    const inBackup = (name: string) => path.join(backupPath, 'companies/acme/vault', name);

    beforeEach(async () => {
      ({ backupPath } = await service().create());
      await makeVersion1(backupPath);
      const file = path.join(backupPath, 'manifest.json');
      const { fileCount, totalSizeBytes, ...manifest } = JSON.parse(await read(file));
      const counted = {
        ...manifest,
        fileCount: fileCount + 1,
        totalSizeBytes: totalSizeBytes + 'finder'.length,
      };
      await fs.writeFile(file, JSON.stringify(counted));
      await fs.writeFile(inBackup('.DS_Store'), 'rewritten since');
      live.exec("insert into notes values ('later')");
    });

    it('is restored when that file has changed', async () => {
      await service().restore(backupPath);
      live.close();
      expect(await applyRestore()).toBe(true);
      expect(await read(vaultFile('plan.md'))).toBe('original');
    });

    it.each([
      ['is missing', () => fs.rm(inBackup('plan.md'))],
      ['is cut short', () => fs.truncate(inBackup('plan.md'), 3)],
    ])('is refused when a vault file %s as well', async (_what, harm) => {
      await harm();
      await fs.writeFile(inBackup('sub/Thumbs.db'), 'explorer');
      await service().restore(backupPath);
      live.close();
      await expect(applyRestore()).rejects.toThrow('plan.md');
      expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
      expect(await read(vaultFile('plan.md'))).toBe('original');
    });
  });

  it('refuses an older backup that lost a file, also when another was added with the same content', async () => {
    await addFile('twin.md', 'original');
    const { backupPath } = await service().create();
    await makeVersion1(backupPath);
    const inBackup = (name: string) => path.join(backupPath, 'companies/acme/vault', name);
    // As many files as before, of another size: a file manager may have changed one of its own.
    await fs.rm(inBackup('plan.md'));
    await fs.writeFile(inBackup('.DS_Store'), 'finder');
    await fs.writeFile(vaultFile('plan.md'), 'edited since');
    await service().restore(backupPath);
    live.close();
    await expect(applyRestore()).rejects.toThrow('plan.md');
    expect(await read(vaultFile('plan.md'))).toBe('edited since');
  });

  it('restores an older backup of a file that was edited in the vault', async () => {
    await fs.writeFile(vaultFile('plan.md'), 'edited by hand');
    const { backupPath } = await service().create();
    await makeVersion1(backupPath);
    await fs.writeFile(vaultFile('plan.md'), 'edited again');
    await service().restore(backupPath);
    live.close();
    expect(await applyRestore()).toBe(true);
    expect(await read(vaultFile('plan.md'))).toBe('edited by hand');
  });

  it('accepts an older backup that a file manager has left its own files in', async () => {
    const { backupPath } = await service().create();
    await makeVersion1(backupPath);
    const vault = path.join(backupPath, 'companies', 'acme', 'vault');
    await fs.writeFile(path.join(vault, '.DS_Store'), 'finder');
    await fs.writeFile(path.join(vault, 'sub', 'Thumbs.db'), 'explorer');
    await service().restore(backupPath);
    live.close();

    expect(await applyRestore()).toBe(true);
    expect((await fs.readdir(path.dirname(vaultFile('plan.md')))).sort()).toEqual([
      'plan.md',
      'sub',
    ]);
  });

  describe.each([
    ['a backup', async () => undefined],
    ['a backup from an older version', makeVersion1],
  ])('a file that %s lists but never held', (_name, prepare) => {
    /** Older versions left a file out without a word when it could not be read. */
    async function backUpWithoutPlan(): Promise<string> {
      const aside = path.join(root, 'aside.md');
      await fs.rename(vaultFile('plan.md'), aside);
      const { backupPath } = await service().create();
      await prepare(backupPath);
      await fs.rename(aside, vaultFile('plan.md'));
      return backupPath;
    }

    it.each([
      ['as it was added', 'original'],
      ['edited since', 'the only copy of a long edit'],
    ])('stays where it is, %s', async (_what, content) => {
      const backupPath = await backUpWithoutPlan();
      await fs.writeFile(vaultFile('plan.md'), content);
      await service().restore(backupPath);
      live.close();
      const report = vi.fn();

      expect(await applyRestore({}, report)).toBe(true);

      expect(await read(vaultFile('plan.md'))).toBe(content);
      expect(await read(vaultFile('sub/deep.md'))).toBe('deep');
      expect(report).not.toHaveBeenCalled();
    });

    it('stays as it was edited when another file in the backup was added with the same content', async () => {
      await addFile('twin.md', 'original');
      const backupPath = await backUpWithoutPlan();
      await fs.writeFile(vaultFile('plan.md'), 'the only copy of a long edit');
      await service().restore(backupPath);
      live.close();

      expect(await applyRestore()).toBe(true);

      expect(await read(vaultFile('plan.md'))).toBe('the only copy of a long edit');
      expect(await read(vaultFile('twin.md'))).toBe('original');
    });

    it('comes back from another file with the same content when it is gone from here', async () => {
      await addFile('twin.md', 'original');
      const backupPath = await backUpWithoutPlan();
      await fs.rm(vaultFile('plan.md'));
      await service().restore(backupPath);
      live.close();
      const report = vi.fn();

      expect(await applyRestore({}, report)).toBe(true);

      expect(await read(vaultFile('plan.md'))).toBe('original');
      expect(report).not.toHaveBeenCalled();
    });

    it('is reported when it is not on this computer either', async () => {
      const backupPath = await backUpWithoutPlan();
      await fs.rm(vaultFile('plan.md'));
      await service().restore(backupPath);
      live.close();
      const report = vi.fn();

      expect(await applyRestore({}, report)).toBe(true);

      expect(report.mock.calls).toEqual([[{ slug: 'acme', path: 'plan.md' }]]);
      expect(await read(vaultFile('sub/deep.md'))).toBe('deep');
    });
  });

  describe('a vault that the backup holds no files for', () => {
    const emptyTheVault = async () => {
      await removeFile('plan.md');
      await removeFile('sub/deep.md');
      await fs.rmdir(vaultFile('sub'));
    };

    it.each([
      ['a backup', async () => undefined],
      ['a backup from an older version', makeVersion1],
    ])('is empty again after restoring %s', async (_name, prepare) => {
      await emptyTheVault();
      const { backupPath } = await service().create();
      await prepare(backupPath);
      await addFile('later.md', 'later');
      await service().restore(backupPath);
      live.close();

      expect(await applyRestore()).toBe(true);

      await expect(fs.access(vaultFile('later.md'))).rejects.toThrow();
    });

    it('is taken away when its workspace was made after the backup', async () => {
      const { backupPath } = await service().create();
      await fs.mkdir(path.dirname(vaultFile('note.md', 'newer')), { recursive: true });
      await fs.writeFile(vaultFile('note.md', 'newer'), 'newer');
      const workFolder = path.join(paths.companiesBasePath, 'newer', 'runtimes');
      await fs.mkdir(workFolder);
      await service().restore(backupPath);
      live.close();

      expect(await applyRestore()).toBe(true);

      await expect(fs.access(vaultFile('note.md', 'newer'))).rejects.toThrow();
      await expect(fs.access(workFolder)).resolves.toBeUndefined();
    });

    it('keeps its files when the restore fails', async () => {
      const { backupPath } = await service().create();
      await fs.mkdir(path.dirname(vaultFile('note.md', 'newer')), { recursive: true });
      await fs.writeFile(vaultFile('note.md', 'newer'), 'newer');
      await service().restore(backupPath);
      live.close();
      inUse.add(path.dirname(vaultFile('note.md', 'newer')));

      await expect(applyRestore()).rejects.toThrow('EBUSY');

      expect(await read(vaultFile('note.md', 'newer'))).toBe('newer');
      expect(await read(vaultFile('plan.md'))).toBe('original');
    });
  });

  describe('when the restore is done but not everything can be cleaned up', () => {
    const requestFile = () => path.join(paths.backupsDir, 'restore-pending.json');
    const workOn = () => {
      const db = new Database(paths.dbPath, { fileMustExist: true });
      db.exec("insert into notes values ('after the restore')");
      db.close();
    };

    beforeEach(async () => {
      const { backupPath } = await service().create();
      live.exec("insert into notes values ('later')");
      await service().restore(backupPath);
      live.close();
    });

    it.each([
      ['its request', requestFile],
      ['the old database', () => `${paths.dbPath}.previous`],
      ['the old files', () => `${path.dirname(vaultFile('plan.md'))}.previous`],
    ])('never undoes it, whatever holds on to %s', async (_name, held) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      undeletable.add(held());
      expect(await applyRestore()).toBe(true);
      expect(warn).toHaveBeenCalledOnce();
      workOn();

      expect(await applyRestore()).toBe(false);
      expect(titles(paths.dbPath)).toEqual(['after the restore', 'kept']);

      undeletable.clear();
      expect(await applyRestore()).toBe(false);
      expect(titles(paths.dbPath)).toEqual(['after the restore', 'kept']);
      expect((await fs.readdir(root)).sort()).toEqual(['backups', 'companies', 'team-x.sqlite']);
      await expect(fs.access(requestFile())).rejects.toThrow();
    });

    it('does not open the workspace until the restore is recorded as done', async () => {
      inUse.add(requestFile());
      await expect(applyRestore()).rejects.toThrow(UnfinishedRestoreError);
      await expect(applyRestore()).rejects.toThrow(UnfinishedRestoreError);

      inUse.clear();
      expect(await applyRestore()).toBe(true);
      expect(titles(paths.dbPath)).toEqual(['kept']);
    });
  });

  it('does not open the workspace while the request for a restore cannot be read', async () => {
    const { backupPath } = await service().create();
    live.exec("insert into notes values ('later')");
    await service().restore(backupPath);
    live.close();
    unreadable.add(path.join(paths.backupsDir, 'restore-pending.json'));
    await expect(applyRestore()).rejects.toThrow(UnfinishedRestoreError);

    unreadable.clear();
    expect(await applyRestore()).toBe(true);
    expect(titles(paths.dbPath)).toEqual(['kept']);
  });

  it('does not open the workspace while a failed restore could still be tried again', async () => {
    const { backupPath } = await service().create();
    live.exec("insert into notes values ('later')");
    await service().restore(backupPath);
    live.close();
    await fs.rm(backupPath, { recursive: true });
    undeletable.add(path.join(paths.backupsDir, 'restore-pending.json'));

    await expect(applyRestore()).rejects.toThrow(UnfinishedRestoreError);

    undeletable.clear();
    await expect(applyRestore()).rejects.toThrow('not a Team-X backup');
    expect(titles(paths.dbPath)).toEqual(['kept', 'later']);
  });

  describe('when the power fails while the files are being swapped', () => {
    let backupPath: string;

    /** Six renames: the request, the database out and in, the files out and in, the commit. */
    const failAfter = async (renames: number) => {
      const backups = service();
      ({ backupPath } = await backups.create());
      live.exec("insert into notes values ('later')");
      await fs.writeFile(vaultFile('plan.md'), 'changed');
      await backups.restore(backupPath);
      live.close();

      power.renamesLeft = renames;
      await expect(applyRestore()).rejects.toThrow('power cut');
      power.renamesLeft = Number.POSITIVE_INFINITY;
    };

    it.each([0, 1, 2, 3, 4, 5])('finishes on the next start, after %i renames', async (renames) => {
      await failAfter(renames);

      expect(await applyRestore()).toBe(true);

      expect(titles(paths.dbPath)).toEqual(['kept']);
      expect(await fs.readFile(vaultFile('plan.md'), 'utf-8')).toBe('original');
      expect((await fs.readdir(root)).sort()).toEqual(['backups', 'companies', 'team-x.sqlite']);
      expect(await fs.readdir(path.join(paths.companiesBasePath, 'acme'))).toEqual(['vault']);
    });

    it.each([0, 1, 2, 3, 4, 5])(
      'keeps the workspace when the backup is gone by then, after %i renames',
      async (renames) => {
        await failAfter(renames);
        await fs.rm(backupPath, { recursive: true });

        await expect(applyRestore()).rejects.toThrow();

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
