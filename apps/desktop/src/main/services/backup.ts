/**
 * Backups of the whole app: the SQLite database plus every workspace's vault,
 * in a plain folder (`backup-contents.ts` says what is in it).
 *
 * Restoring replaces the live database and vaults. The caller confirms with the
 * user first.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { BackupEntry, BackupManifest } from '@team-x/shared-types';

import {
  type VaultFileEntry,
  backupCompaniesPath,
  backupDbPath,
  copyWritable,
  listFiles,
  listFolders,
  orIfMissing,
  readBackupContents,
  readManifest,
  readVaultRecords,
  vaultPath,
  withoutLitter,
  writeManifest,
} from './backup-contents.js';
import { type WorkspacePaths, requestRestore } from './backup-restore.js';
import { hashFile } from './file-hash.js';

export interface BackupServiceDeps extends WorkspacePaths {
  /** App version string for the manifest. */
  appVersion: string;
  /** Writes a complete copy of the live database, recent writes included. */
  snapshotDatabase: (destination: string) => Promise<void>;
  countCompanies: () => number;
  /** Restarts the app, which is when a restore takes effect. */
  restartApp: () => void;
}

export function createBackupService(deps: BackupServiceDeps) {
  const {
    companiesBasePath,
    backupsDir,
    appVersion,
    snapshotDatabase,
    countCompanies,
    restartApp,
  } = deps;

  /** Copies one vault file. Null when it is no longer there. */
  async function copyVaultFile(
    backupPath: string,
    slug: string,
    name: string,
  ): Promise<VaultFileEntry | null> {
    const copy = path.join(vaultPath(backupCompaniesPath(backupPath), slug), name);
    await fs.mkdir(path.dirname(copy), { recursive: true });
    const live = path.join(vaultPath(companiesBasePath, slug), name);
    const found = await orIfMissing(
      copyWritable(live, copy).then(() => true),
      false,
    );
    if (!found) return null;
    return { path: name, sizeBytes: (await fs.stat(copy)).size, sha256: await hashFile(copy) };
  }

  /**
   * Copies the vaults and the database so that they agree, although people and
   * agents go on working meanwhile. Files go first. The vault adds a file before
   * its row and removes it after, so a file the database copy lists is either
   * copied by now, or can be, or was removed, which a newer copy knows.
   */
  async function copyWorkspaces(backupPath: string): Promise<Map<string, VaultFileEntry[]>> {
    const vaults = new Map<string, Map<string, VaultFileEntry>>();
    async function copy(slug: string, name: string): Promise<VaultFileEntry | null> {
      const entry = await copyVaultFile(backupPath, slug, name);
      const files = vaults.get(slug) ?? new Map<string, VaultFileEntry>();
      vaults.set(slug, files);
      if (entry) files.set(name, entry);
      return entry;
    }

    /** Under this name, or under another one that a restore can copy it from. */
    function hasContent(slug: string, name: string, sha256: string): boolean {
      const files = vaults.get(slug) ?? new Map<string, VaultFileEntry>();
      const sameName = files.get(name);
      return (sameName ? [sameName] : [...files.values()]).some((file) => file.sha256 === sha256);
    }

    for (const slug of await listFolders(companiesBasePath)) {
      vaults.set(slug, new Map());
      const names = await listFiles(vaultPath(companiesBasePath, slug));
      for (const file of withoutLitter(names.map((name) => ({ path: name })))) {
        await copy(slug, file.path);
      }
    }

    const dbCopy = backupDbPath(backupPath);
    /** Not on the disk, although the database lists them. */
    const absent = new Set<string>();
    for (let isSettled = false; !isSettled; ) {
      isSettled = true;
      await fs.rm(dbCopy, { force: true });
      await snapshotDatabase(dbCopy);
      for (const { slug, path: name, sha256 } of readVaultRecords(dbCopy)) {
        const key = `${slug}/${name}`;
        if (absent.has(key) || hasContent(slug, name, sha256)) continue;
        if (await copy(slug, name)) continue;
        absent.add(key);
        isSettled = false;
      }
    }

    return new Map([...vaults].map(([slug, files]) => [slug, [...files.values()]]));
  }

  return {
    /**
     * Copies the database and every vault file into a new dated folder. A backup
     * that cannot be finished is removed, so whatever is listed is complete.
     */
    async create(destination?: string): Promise<{ backupPath: string; manifest: BackupManifest }> {
      const createdAt = new Date().toISOString();
      const backupPath = path.join(
        destination ?? backupsDir,
        `backup-${createdAt.replace(/[:.]/g, '-').slice(0, 19)}`,
      );
      await fs.mkdir(path.dirname(backupPath), { recursive: true });
      // Not recursive: a second backup in the same second must not write into the first.
      await fs.mkdir(backupPath);

      try {
        const vaults = await copyWorkspaces(backupPath);
        const dbCopy = backupDbPath(backupPath);
        const manifest = await writeManifest(
          backupPath,
          {
            createdAt,
            appVersion,
            companyCount: countCompanies(),
            dbSizeBytes: (await fs.stat(dbCopy)).size,
          },
          {
            dbSha256: await hashFile(dbCopy),
            vaults: [...vaults].map(([slug, files]) => ({ slug, files })),
          },
        );
        return { backupPath, manifest };
      } catch (err) {
        await fs.rm(backupPath, { recursive: true, force: true });
        throw err;
      }
    },

    /**
     * Asks for `backupPath` to replace the database and the vaults, then restarts.
     * The replacing happens on the next start (`backup-restore.ts`), because the
     * app cannot swap a database it has open.
     */
    async restore(backupPath: string): Promise<BackupManifest> {
      await readBackupContents(backupPath);
      const manifest = await readManifest(backupPath);
      if (manifest === null) throw new Error(`This folder is not a Team-X backup: ${backupPath}`);

      await requestRestore(backupsDir, backupPath);
      restartApp();
      return manifest;
    },

    /**
     * Delete a backup directory permanently. Used by the Settings UI to
     * prune old backups without leaving the app — there is no undo.
     *
     * Safety contract:
     *
     *  - The argument is a full filesystem path, taken verbatim from the
     *    renderer's `BackupEntry.path`. To prevent any chance of a
     *    directory-traversal bug deleting `C:\Windows` (or `/etc`), the
     *    path MUST resolve inside `backupsDir`. We compute the relative
     *    path and reject anything that escapes (`..`) or absolute-paths
     *    out (`path.relative` returns an absolute path on different
     *    drives on Windows). Callers receive a typed error in those cases.
     *  - The directory must exist. A missing path is treated as success
     *    (idempotent delete) so a renderer race that double-clicks the
     *    button does not surface an error to the user.
     *  - `fs.rm` is invoked with `recursive: true` to clear the manifest +
     *    DB copy + vault snapshots inside the backup directory.
     *
     * Returns the deleted path so the IPC layer can echo it for audit
     * logging without a second round trip.
     */
    async delete(backupPath: string): Promise<{ deletedPath: string }> {
      if (typeof backupPath !== 'string' || backupPath.length === 0) {
        throw new Error('[backup] delete: backupPath is required');
      }

      const resolved = path.resolve(backupPath);
      const resolvedRoot = path.resolve(backupsDir);
      const relative = path.relative(resolvedRoot, resolved);
      const escapesRoot =
        relative.length === 0 || relative.startsWith('..') || path.isAbsolute(relative);
      if (escapesRoot) {
        throw new Error(
          `[backup] delete: refusing to delete path outside backups directory: ${backupPath}`,
        );
      }

      try {
        await fs.access(resolved);
      } catch {
        // Already gone — treat as success.
        return { deletedPath: resolved };
      }

      await fs.rm(resolved, { recursive: true, force: true });
      return { deletedPath: resolved };
    },

    /** Every backup in the backups folder, newest first. One without a manifest lists as unreadable. */
    async list(): Promise<BackupEntry[]> {
      const folders = await orIfMissing(fs.readdir(backupsDir, { withFileTypes: true }), []);
      const entries: BackupEntry[] = [];
      for (const folder of folders) {
        if (!folder.isDirectory() || !folder.name.startsWith('backup-')) continue;
        const backupPath = path.join(backupsDir, folder.name);
        const manifest = await readManifest(backupPath);
        entries.push({
          filename: folder.name,
          path: backupPath,
          createdAt: manifest?.createdAt ?? (await fs.stat(backupPath)).mtime.toISOString(),
          sizeBytes: manifest?.totalSizeBytes ?? 0,
          manifest,
        });
      }
      return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  };
}
