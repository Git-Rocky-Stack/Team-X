/**
 * Which file, and which backup, a restore puts back. Two names can lead to one
 * file on one disk and to two on another, and a folder can be replaced between
 * choosing a backup and the restart. Neither may cost anybody their work.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import Database from 'better-sqlite3';
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyPendingRestore } from './backup-restore.js';
import { createBackupService } from './backup.js';

const SCHEMA = `
  create table __drizzle_migrations (hash text, created_at numeric);
  insert into __drizzle_migrations values ('first', 100);
  create table companies (id text primary key, slug text);
  create table file_vault (company_id text, vault_path text, sha256 text, size_bytes integer);
  create table notes (title text);
  insert into companies values ('acme-id', 'acme');
  insert into notes values ('kept');
`;

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex');
const read = (file: string) => fs.readFile(file, 'utf-8');
const exists = (file: string) =>
  fs.access(file).then(
    () => true,
    () => false,
  );

/** Makes `folder` tell `a` from `A`. Windows can do that for one folder; Linux always does. */
async function tellCaseApart(folder: string): Promise<void> {
  await fs.mkdir(folder, { recursive: true });
  if (process.platform !== 'win32') return;
  execFileSync('fsutil.exe', ['file', 'setCaseSensitiveInfo', folder, 'enable']);
}

/** Whether this computer has folders of both kinds, so that a backup can move between them. */
const hasBothKinds = process.platform === 'win32';

describe('what a restore puts back', () => {
  let root: string;
  let paths: { dbPath: string; companiesBasePath: string; backupsDir: string };
  let live: Database.Database;
  let restartApp: Mock<() => void>;

  const vault = (companies = paths.companiesBasePath) => path.join(companies, 'acme', 'vault');
  const vaultFile = (name: string) => path.join(vault(), name);
  const listInDatabase = (name: string, content: string) =>
    live
      .prepare('insert into file_vault values (?, ?, ?, ?)')
      .run('acme-id', name, sha256(content), content.length);
  const addFile = async (name: string, content: string) => {
    await fs.mkdir(vault(), { recursive: true });
    await fs.writeFile(vaultFile(name), content);
    listInDatabase(name, content);
  };
  const service = () =>
    createBackupService({
      ...paths,
      appVersion: '0.0.0-test',
      snapshotDatabase: async (destination) => {
        await live.backup(destination);
      },
      countCompanies: () => 1,
      restartApp,
    });
  /** `onChecked` runs once the backup is known to be the chosen one, before it is copied. */
  const applyRestore = (onChecked: () => void = () => undefined) =>
    applyPendingRestore(
      paths,
      {
        newest() {
          onChecked();
          return 100;
        },
        run: () => undefined,
      },
      vi.fn(),
    );
  const notes = () => {
    const db = new Database(paths.dbPath, { fileMustExist: true });
    const rows = db.prepare('select title from notes order by title').all() as { title: string }[];
    db.close();
    return rows.map(({ title }) => title);
  };
  /** Rewrites the manifest as the app did before 2026-12: counts and sizes, but no list of files. */
  const makeVersion1 = async (backupPath: string) => {
    const file = path.join(backupPath, 'manifest.json');
    const { vaults: _vaults, dbSha256: _dbSha256, ...manifest } = JSON.parse(await read(file));
    await fs.writeFile(file, JSON.stringify({ ...manifest, version: '1' }));
  };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'team-x-identity-'));
    paths = {
      dbPath: path.join(root, 'team-x.sqlite'),
      companiesBasePath: path.join(root, 'companies'),
      backupsDir: path.join(root, 'backups'),
    };
    restartApp = vi.fn<() => void>();
    live = new Database(paths.dbPath);
    live.pragma('journal_mode = WAL');
    live.exec(SCHEMA);
  });
  afterEach(async () => {
    if (live.open) live.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  describe('two names of one file, next to a copy of what it was', () => {
    /** The names are one file where letter case does not count. The third one is a file of its own. */
    async function backUpAnEditedFile(): Promise<string> {
      await addFile('plan.md', 'original');
      listInDatabase('PLAN.md', 'original');
      await addFile('copy.md', 'original');
      await fs.writeFile(vaultFile('plan.md'), 'edited in the vault');
      return (await service().create()).backupPath;
    }

    it.each([
      ['a backup', async () => undefined],
      ['a backup from an older version', makeVersion1],
    ])('keep the edit of that file, from %s', async (_name, prepare) => {
      const backupPath = await backUpAnEditedFile();
      const isOneFile = await exists(vaultFile('PLAN.md'));
      await prepare(backupPath);
      await service().restore(backupPath);
      live.close();

      expect(await applyRestore()).toBe(true);

      expect(await read(vaultFile('plan.md'))).toBe('edited in the vault');
      if (isOneFile) expect(await read(vaultFile('PLAN.md'))).toBe('edited in the vault');
      expect(await read(vaultFile('copy.md'))).toBe('original');
    });

    it.runIf(hasBothKinds).each([
      ['a backup', async () => undefined],
      ['a backup from an older version', makeVersion1],
    ])('are two files with the edit where letter case counts, from %s', async (_name, prepare) => {
      const backupPath = await backUpAnEditedFile();
      await prepare(backupPath);
      await service().restore(backupPath);
      live.close();
      await fs.rm(vault(), { recursive: true });
      await tellCaseApart(path.dirname(vault()));

      expect(await applyRestore()).toBe(true);

      expect((await fs.readdir(vault())).sort()).toEqual(['PLAN.md', 'copy.md', 'plan.md']);
      expect(await read(vaultFile('plan.md'))).toBe('edited in the vault');
      expect(await read(vaultFile('PLAN.md'))).toBe('edited in the vault');
    });
  });

  describe.runIf(hasBothKinds)('two files whose names differ in letter case only', () => {
    const addBoth = async () => {
      await tellCaseApart(vault());
      await addFile('plan.md', 'the small one');
      await addFile('PLAN.md', 'the large one');
    };

    it('are not backed up to a disk that would keep one of them', async () => {
      await addBoth();
      await expect(service().create()).rejects.toThrow(/plan\.md.*letter case/i);
      expect(await service().list()).toEqual([]);
    });

    it('are not restored to a disk that would keep one of them', async () => {
      await addBoth();
      await tellCaseApart(paths.backupsDir);
      const { backupPath } = await service().create();
      live.exec("insert into notes values ('later')");
      await service().restore(backupPath);
      live.close();
      await fs.rm(path.dirname(vault()), { recursive: true });
      await fs.mkdir(vault(), { recursive: true });
      await fs.writeFile(vaultFile('since.md'), 'since');

      await expect(applyRestore()).rejects.toThrow(/plan\.md.*letter case/i);

      expect(notes()).toEqual(['kept', 'later']);
      expect(await fs.readdir(vault())).toEqual(['since.md']);
    });
  });

  describe('when another backup lies in the place of the chosen one', () => {
    let chosen: string;

    beforeEach(async () => {
      await addFile('plan.md', 'original');
      chosen = (await service().create()).backupPath;
      live.exec("insert into notes values ('later')");
    });

    /** Makes a second, complete backup and puts it where the chosen one was. */
    async function replaceChosen(prepare: (backupPath: string) => Promise<void>) {
      const other = (await service().create(path.join(root, 'elsewhere'))).backupPath;
      await prepare(other);
      await fs.rename(chosen, path.join(root, 'aside'));
      await fs.rename(other, chosen);
    }
    const expectUntouched = async () => {
      expect(notes()).toEqual(['kept', 'later', 'much later']);
      expect(await read(vaultFile('plan.md'))).toBe('changed since');
      expect(await applyRestore()).toBe(false);
    };

    it.each([
      ['a backup', async () => undefined],
      ['a backup from an older version', makeVersion1],
    ])('changes nothing, for %s', async (_name, prepare) => {
      await prepare(chosen);
      await service().restore(chosen);
      await replaceChosen(prepare);
      live.exec("insert into notes values ('much later')");
      live.close();
      await fs.writeFile(vaultFile('plan.md'), 'changed since');

      await expect(applyRestore()).rejects.toThrow('not the one you chose');

      await expectUntouched();
    });

    it('changes nothing when only the log of an older backup is another one', async () => {
      const inBackup = path.join(chosen, 'team-x.sqlite');
      await makeVersion1(chosen);
      await service().restore(chosen);
      const donor = path.join(root, 'donor.sqlite');
      await fs.copyFile(inBackup, donor);
      const db = new Database(donor);
      db.exec("insert into notes values ('from another day')");
      await fs.copyFile(`${donor}-wal`, `${inBackup}-wal`);
      db.close();
      live.exec("insert into notes values ('much later')");
      live.close();
      await fs.writeFile(vaultFile('plan.md'), 'changed since');

      await expect(applyRestore()).rejects.toThrow('not the one you chose');

      await expectUntouched();
    });

    describe('of which a file was edited in the vault before', () => {
      const inBackup = (name: string) => path.join(chosen, name);
      const plan = 'companies/acme/vault/plan.md';

      beforeEach(async () => {
        await fs.writeFile(vaultFile('plan.md'), 'edited version A');
        await fs.rm(chosen, { recursive: true });
        chosen = (await service().create(path.join(root, 'edited'))).backupPath;
        await makeVersion1(chosen);
        await fs.writeFile(vaultFile('plan.md'), 'changed since');
        live.exec("insert into notes values ('much later')");
        await service().restore(chosen);
        live.close();
      });
      const expectLaterWorkKept = async () => {
        expect(notes()).toEqual(['kept', 'later', 'much later']);
        expect(await read(vaultFile('plan.md'))).toBe('changed since');
        expect(await applyRestore()).toBe(false);
      };

      it('changes nothing when that file is another one of the same size', async () => {
        await fs.writeFile(inBackup(plan), 'edited version B');
        await expect(applyRestore()).rejects.toThrow('not the one you chose');
        await expectLaterWorkKept();
      });

      it('changes nothing when that file is replaced while it is restored', async () => {
        const replace = () => writeFileSync(inBackup(plan), 'edited version B');
        await expect(applyRestore(replace)).rejects.toThrow(/damaged.*plan\.md/);
        await expectLaterWorkKept();
      });

      it('changes nothing when the database is replaced while it is restored', async () => {
        const replace = () => {
          const db = new Database(inBackup('team-x.sqlite'));
          db.exec("insert into notes values ('from another day')");
          db.close();
        };
        await expect(applyRestore(replace)).rejects.toThrow('database is damaged');
        await expectLaterWorkKept();
      });

      it('leaves out a log that turns up while it is restored', async () => {
        const donor = path.join(root, 'donor.sqlite');
        await fs.copyFile(inBackup('team-x.sqlite'), donor);
        const db = new Database(donor);
        db.exec("insert into notes values ('from another day')");
        const replace = () => copyFileSync(`${donor}-wal`, `${inBackup('team-x.sqlite')}-wal`);
        expect(await applyRestore(replace)).toBe(true);
        db.close();
        expect(notes()).toEqual(['kept', 'later']);
        expect(await read(vaultFile('plan.md'))).toBe('edited version A');
      });
    });

    it('restores the chosen one from the place it was put back to', async () => {
      await service().restore(chosen);
      await replaceChosen(async () => undefined);
      await fs.rm(chosen, { recursive: true });
      await fs.rename(path.join(root, 'aside'), chosen);
      live.close();

      expect(await applyRestore()).toBe(true);
      expect(notes()).toEqual(['kept']);
    });
  });
});
