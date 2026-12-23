/**
 * The second half of a restore. The app cannot swap the database it has open,
 * so `restore` only leaves a request behind and restarts; this runs on the next
 * start, before anything opens the database.
 *
 * Everything is copied and checked first, next to where it will live. Only then
 * do the renames happen, and they are undone if one fails, so a restore either
 * replaces the workspace data or leaves it exactly as it was. The request notes
 * the renames before they start, so that also holds when the power fails.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import Database from 'better-sqlite3';

export const BACKUP_DB_FILE = 'team-x.sqlite';
export const BACKUP_COMPANIES_DIR = 'companies';
const REQUEST_FILE = 'restore-pending.json';

export interface WorkspacePaths {
  /** The SQLite database file. */
  dbPath: string;
  /** Holds one folder per workspace, each with a `vault`. */
  companiesBasePath: string;
  backupsDir: string;
}

const isMissing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT';

/** `fallback` when the path does not exist; any other failure is a real one. */
export async function orIfMissing<T, F>(work: Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await work;
  } catch (err) {
    if (isMissing(err)) return fallback;
    throw err;
  }
}

interface Swap {
  target: string;
  /** False for a file that the restore only takes away. */
  hasReplacement: boolean;
}

interface RestoreRequest {
  backupPath: string;
  /** Present once the renames have begun. */
  swaps?: Swap[];
}

async function writeRequest(backupsDir: string, request: RestoreRequest): Promise<void> {
  await fs.writeFile(path.join(backupsDir, REQUEST_FILE), JSON.stringify(request));
}

export async function requestRestore(backupsDir: string, backupPath: string): Promise<void> {
  await fs.mkdir(backupsDir, { recursive: true });
  await writeRequest(backupsDir, { backupPath });
}

/** Copies the backup's database to `destination` as one checked file. */
async function stageDatabase(source: string, destination: string): Promise<void> {
  await fs.copyFile(source, destination);
  // Backups made before 2026-12 may keep recent rows in a separate log.
  await orIfMissing(fs.copyFile(`${source}-wal`, `${destination}-wal`), undefined);
  const db = new Database(destination, { fileMustExist: true });
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    const result = db.pragma('quick_check', { simple: true });
    if (result !== 'ok') throw new Error(`The backup's database is damaged: ${String(result)}`);
  } finally {
    db.close();
  }
}

const incoming = (target: string) => `${target}.incoming`;
const previous = (target: string) => `${target}.previous`;

/** Moves every replacement into place, or none of them. */
async function swapAll(swaps: readonly Swap[]): Promise<void> {
  const undo: Array<() => Promise<unknown>> = [];
  try {
    for (const { target, hasReplacement } of swaps) {
      const moved = await orIfMissing(
        fs.rename(target, previous(target)).then(() => true),
        false,
      );
      if (moved) undo.push(() => fs.rename(previous(target), target));
      if (hasReplacement) {
        await fs.rename(incoming(target), target);
        undo.push(() => fs.rename(target, incoming(target)));
      }
    }
  } catch (err) {
    for (const step of undo.reverse()) await step();
    throw err;
  }
}

/** Puts back what an earlier start set aside before it was cut off. */
async function undoInterrupted(swaps: readonly Swap[]): Promise<void> {
  for (const { target } of swaps) {
    if (!(await orIfMissing(fs.stat(previous(target)), null))) continue;
    await fs.rm(target, { recursive: true, force: true });
    await fs.rename(previous(target), target);
  }
}

/**
 * Finishes a restore that was asked for before the restart. Resolves to whether
 * there was one, and rejects with the workspace data untouched when it cannot
 * be done.
 */
export async function applyPendingRestore(paths: WorkspacePaths): Promise<boolean> {
  const { dbPath, companiesBasePath, backupsDir } = paths;
  const requestPath = path.join(backupsDir, REQUEST_FILE);
  const request = await orIfMissing(fs.readFile(requestPath, 'utf-8'), null);
  if (request === null) return false;

  const swaps: Swap[] = [
    { target: dbPath, hasReplacement: true },
    { target: `${dbPath}-wal`, hasReplacement: false },
    { target: `${dbPath}-shm`, hasReplacement: false },
  ];
  const clear = async (name: (target: string) => string) => {
    for (const { target } of swaps) await fs.rm(name(target), { recursive: true, force: true });
  };

  try {
    const { backupPath, swaps: interrupted = [] } = JSON.parse(request) as RestoreRequest;
    await undoInterrupted(interrupted);

    const backupCompanies = path.join(backupPath, BACKUP_COMPANIES_DIR);
    const slugs = await orIfMissing(fs.readdir(backupCompanies), []);
    for (const slug of slugs) {
      swaps.push({ target: path.join(companiesBasePath, slug, 'vault'), hasReplacement: true });
    }

    await clear(incoming);
    await clear(previous);
    await stageDatabase(path.join(backupPath, BACKUP_DB_FILE), incoming(dbPath));
    for (const slug of slugs) {
      await fs.cp(
        path.join(backupCompanies, slug, 'vault'),
        incoming(path.join(companiesBasePath, slug, 'vault')),
        { recursive: true },
      );
    }

    await writeRequest(backupsDir, { backupPath, swaps });
    await swapAll(swaps);
  } finally {
    // One attempt per request, so a bad backup cannot get in the way of every start.
    await fs.rm(requestPath, { force: true });
    await clear(incoming);
  }
  // The restore is done. What cannot be removed now goes with the next one.
  await clear(previous).catch(() => undefined);
  return true;
}
