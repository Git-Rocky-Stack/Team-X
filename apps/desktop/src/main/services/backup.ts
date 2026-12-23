/**
 * Backups of the whole app: the SQLite database plus every workspace's vault.
 *
 * A backup is a plain folder:
 *   - manifest.json (version, time, counts and sizes)
 *   - team-x.sqlite (one complete file, no separate log)
 *   - companies/<slug>/vault/** (vault files, same layout as the live folder)
 *
 * Restoring replaces the live database and vaults. The caller confirms with the
 * user first.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
  BACKUP_COMPANIES_DIR,
  BACKUP_DB_FILE,
  type WorkspacePaths,
  orIfMissing,
  requestRestore,
} from './backup-restore.js';

const MANIFEST_FILE = 'manifest.json';

export interface BackupManifest {
  version: string;
  createdAt: string;
  appVersion: string;
  companyCount: number;
  fileCount: number;
  totalSizeBytes: number;
  dbSizeBytes: number;
}

export interface BackupEntry {
  filename: string;
  path: string;
  createdAt: string;
  sizeBytes: number;
  manifest: BackupManifest | null;
}

export interface BackupServiceDeps extends WorkspacePaths {
  /** App version string for the manifest. */
  appVersion: string;
  /** Writes a complete copy of the live database, recent writes included. */
  snapshotDatabase: (destination: string) => Promise<void>;
  countCompanies: () => number;
  /** Restarts the app, which is when a restore takes effect. */
  restartApp: () => void;
}

/** Copies one folder and returns what was copied. A folder that does not exist holds nothing. */
async function copyVault(
  source: string,
  destination: string,
): Promise<{ files: number; bytes: number }> {
  const entries = await orIfMissing(
    fs.readdir(source, { recursive: true, withFileTypes: true }),
    [],
  );
  let files = 0;
  let bytes = 0;
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const from = path.join(entry.parentPath, entry.name);
    const to = path.join(destination, path.relative(source, from));
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(from, to);
    files += 1;
    bytes += (await fs.stat(to)).size;
  }
  return { files, bytes };
}

/** Null when the manifest is missing or cannot be read. */
async function readManifest(backupPath: string): Promise<BackupManifest | null> {
  try {
    return JSON.parse(await fs.readFile(path.join(backupPath, MANIFEST_FILE), 'utf-8'));
  } catch {
    return null;
  }
}

const SQLITE_HEADER = 'SQLite format 3\0';

async function isSqliteFile(file: string): Promise<boolean> {
  const handle = await fs.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
    return buffer.toString('latin1', 0, bytesRead) === SQLITE_HEADER;
  } finally {
    await handle.close();
  }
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
        const dbCopy = path.join(backupPath, BACKUP_DB_FILE);
        await snapshotDatabase(dbCopy);
        const dbSizeBytes = (await fs.stat(dbCopy)).size;

        let fileCount = 0;
        let vaultBytes = 0;
        for (const slug of await orIfMissing(fs.readdir(companiesBasePath), [])) {
          const copied = await copyVault(
            path.join(companiesBasePath, slug, 'vault'),
            path.join(backupPath, BACKUP_COMPANIES_DIR, slug, 'vault'),
          );
          fileCount += copied.files;
          vaultBytes += copied.bytes;
        }

        const manifest: BackupManifest = {
          version: '1',
          createdAt,
          appVersion,
          companyCount: countCompanies(),
          fileCount,
          totalSizeBytes: dbSizeBytes + vaultBytes,
          dbSizeBytes,
        };
        await fs.writeFile(path.join(backupPath, MANIFEST_FILE), JSON.stringify(manifest, null, 2));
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
      const manifest = await readManifest(backupPath);
      if (manifest === null) throw new Error(`This folder is not a Team-X backup: ${backupPath}`);

      if (!(await orIfMissing(isSqliteFile(path.join(backupPath, BACKUP_DB_FILE)), false))) {
        throw new Error('This backup cannot be restored. The database is damaged or missing.');
      }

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
