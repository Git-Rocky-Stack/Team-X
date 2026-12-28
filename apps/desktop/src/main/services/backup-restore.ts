/**
 * The second half of a restore. The app cannot swap the database it has open,
 * so `restore` only leaves a request behind and restarts; this runs on the next
 * start, before anything opens the database.
 *
 * A request goes through three states, each written in one step:
 *   1. asked for: nothing has changed yet;
 *   2. swapping: it lists what is being renamed. A start that finds this undoes
 *      the renames and begins again;
 *   3. done: only the old data is left to remove. Nothing is ever undone now.
 *
 * Everything is copied, checked and upgraded in state 1, next to where it will live. The
 * app opens only when no request could still change its data: after state 3, or
 * once a failed request is gone. So a restore either replaces the workspace data
 * or leaves it exactly as it was, also when the power fails or a file is in use,
 * and it never reaches the work that was done after it.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import Database from 'better-sqlite3';

import {
  type BackupContents,
  type VaultFileEntry,
  type VaultRecord,
  backupCompaniesPath,
  backupDbPath,
  backupLogPath,
  cannotKeepBoth,
  copyToFreeName,
  copyWritable,
  incomplete,
  keyOf,
  listFolders,
  orIfMissing,
  readBackupContents,
  readVaultRecords,
  vaultPath,
} from './backup-contents.js';
import { hashFile } from './file-hash.js';

const REQUEST_FILE = 'restore-pending.json';

export interface WorkspacePaths {
  /** The SQLite database file. */
  dbPath: string;
  /** Holds one folder per workspace, each with a `vault`. */
  companiesBasePath: string;
  backupsDir: string;
}

/** The migrations that this version of the app has. */
export interface AppMigrations {
  /** When the newest one was made, which is how a database records it. */
  newest(): number;
  /** Brings a database file up to this version. */
  run(dbFile: string): void;
}

/**
 * The restore is neither done nor given up, so the database must not be opened:
 * the next start may still replace it.
 */
export class UnfinishedRestoreError extends Error {
  constructor(cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(
      `Restoring the backup could not be finished, because a file could not be read or moved (${reason}). Nothing is lost. Close other programs that may be using the Team-X data folder, then start Team-X again.`,
      { cause },
    );
    this.name = 'UnfinishedRestoreError';
  }
}

interface Swap {
  target: string;
  /** False for a target that the restore only takes away. */
  hasReplacement: boolean;
  /** False when there was nothing to replace, so undoing takes the replacement away again. */
  existed: boolean;
}

/** The backup somebody chose. Another one can lie at its path by the time it is restored. */
interface ChosenBackup {
  backupPath: string;
  identity: string;
}

type RestoreRequest =
  | (ChosenBackup & { swaps?: Swap[]; isDone?: false })
  | { isDone: true; swaps: Swap[] };

/** Makes sure that the content of a file survives a power cut. */
async function flush(file: string): Promise<void> {
  const handle = await fs.open(file, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Replaces the request in one step, so that it is never half written. */
async function writeRequest(backupsDir: string, request: RestoreRequest): Promise<void> {
  const file = path.join(backupsDir, REQUEST_FILE);
  const draft = `${file}.draft`;
  await fs.writeFile(draft, JSON.stringify(request));
  await flush(draft);
  await fs.rename(draft, file);
}

export async function requestRestore(backupsDir: string, chosen: ChosenBackup): Promise<void> {
  await fs.mkdir(backupsDir, { recursive: true });
  await writeRequest(backupsDir, chosen);
}

const incoming = (target: string) => `${target}.incoming`;
const previous = (target: string) => `${target}.previous`;

async function clear(names: readonly string[]): Promise<void> {
  for (const name of names) await fs.rm(name, { recursive: true, force: true });
}

const exists = async (name: string) => (await orIfMissing(fs.stat(name), null)) !== null;

// ---------------------------------------------------------------------------
// Copying and checking
// ---------------------------------------------------------------------------

/** Rejects unless `file` is a sound Team-X database that this version can open. */
function checkDatabase(file: string, newestMigration: number): void {
  const db = new Database(file, { fileMustExist: true });
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    const result = db.pragma('quick_check', { simple: true });
    if (result !== 'ok') throw new Error(`The backup's database is damaged: ${String(result)}`);

    const tables = db
      .prepare("select 1 from sqlite_master where name in ('companies', '__drizzle_migrations')")
      .all();
    if (tables.length !== 2) throw new Error("The backup's database is not a Team-X database.");
    const { newest } = db
      .prepare('select max(created_at) as newest from __drizzle_migrations')
      .get() as { newest: number | null };
    if (Number(newest) > newestMigration) {
      throw new Error(
        'This backup was made by a newer version of Team-X. Update Team-X to restore it.',
      );
    }
  } finally {
    db.close();
  }
}

/** Copies the backup's database to `destination` as one checked file, still of its own version. */
async function stageDatabase(
  backupPath: string,
  { dbSha256, logSha256 }: BackupContents,
  destination: string,
  newestMigration: number,
): Promise<void> {
  const log = `${destination}-wal`;
  // SQLite would read a log that an earlier attempt left here as part of this copy.
  await clear([log, `${destination}-shm`]);
  await copyWritable(backupDbPath(backupPath), destination);
  let isSame = (await hashFile(destination)) === dbSha256;
  // A log that the backup had no part in came later, and SQLite must not read it.
  if (logSha256 !== null) {
    await copyWritable(backupLogPath(backupPath), log);
    isSame &&= (await hashFile(log)) === logSha256;
  }
  if (!isSame) {
    throw new Error("The backup's database is damaged: it is not the one that was backed up.");
  }
  checkDatabase(destination, newestMigration);
}

const damagedFile = (file: string) =>
  new Error(`The backup is damaged: "${path.basename(file)}" is not the file that was backed up.`);

/**
 * Copies one file, checked against its hash. It never replaces a file that is
 * there, so what one name brought and passed the check stays what it was.
 */
async function stageFile(source: string, destination: string, sha256: string) {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const isCopied = await copyToFreeName(source, destination);
  if ((await hashFile(destination)) !== sha256) {
    throw isCopied ? damagedFile(source) : cannotKeepBoth(path.basename(destination));
  }
  await flush(destination);
}

/** Equal for names that a disk may take for one: other letter case, or accents stored differently. */
const foldName = (name: string) => name.normalize('NFC').toLowerCase();

/** A vault file that the restored database lists, but that is nowhere to be found. */
export type MissingFile = Pick<VaultRecord, 'slug' | 'path'>;

/**
 * Copies every vault file next to the live vaults, checked against its hash.
 * Resolves to the files that neither the backup nor the live vault has.
 */
async function stageVaults(
  backupPath: string,
  { vaults, isListed, addsUp, absent, aliases }: BackupContents,
  companiesBasePath: string,
  records: readonly VaultRecord[],
): Promise<MissingFile[]> {
  const recorded = new Map(records.map((row) => [keyOf(row.slug, row.path), row]));

  /**
   * Version 1 has no hashes of its own, but its database does. A file of another
   * size was edited in the vault before the backup, if all sizes add up: one that
   * was damaged later would be missing from the sum.
   */
  function isDamaged(key: string, { sizeBytes, sha256 }: VaultFileEntry): boolean {
    const record = recorded.get(key);
    if (isListed || !record || (addsUp && record.sizeBytes !== sizeBytes)) return false;
    return record.sha256 !== sha256;
  }

  interface Source {
    file: string;
    sha256: string;
  }
  const staged = new Map<string, Source>();
  /** Where the backup has a file with this content. */
  const byContent = new Map<string, Source>();
  const byFoldedName = new Map<string, Source>();
  for (const { slug, files } of vaults) {
    for (const file of files) {
      const key = keyOf(slug, file.path);
      const source: Source = {
        file: path.join(vaultPath(backupCompaniesPath(backupPath), slug), file.path),
        sha256: file.sha256,
      };
      if (isDamaged(key, file)) throw damagedFile(source.file);
      await stageFile(
        source.file,
        path.join(incoming(vaultPath(companiesBasePath, slug)), file.path),
        source.sha256,
      );
      staged.set(key, source);
      byFoldedName.set(foldName(key), source);
      byContent.set(keyOf(slug, source.sha256), source);
    }
  }

  /**
   * The file that a name in the database led to when the backup was made, if the
   * backup lists that file by another name. Version 1 does not say, but two names
   * for one file differ in letter case or accents only.
   */
  function findSameFile(key: string): Source | undefined {
    const sameAs = aliases.get(key);
    if (sameAs !== undefined) return staged.get(sameAs);
    return absent?.has(key) ? undefined : byFoldedName.get(foldName(key));
  }

  const missing: MissingFile[] = [];
  for (const { slug, path: name, sha256 } of records) {
    const key = keyOf(slug, name);
    if (staged.has(key)) continue;
    const vault = vaultPath(companiesBasePath, slug);
    const destination = path.join(incoming(vault), name);
    // Here too this name leads to a file that is already in place.
    if (await exists(destination)) continue;
    // A disk that tells the names apart needs the file by both.
    const sameFile = findSameFile(key);
    if (sameFile !== undefined) {
      await stageFile(sameFile.file, destination, sameFile.sha256);
      continue;
    }
    const wasAbsent = absent?.has(key) ?? addsUp;
    if (!wasAbsent) throw incomplete(`"${name}" of the workspace "${slug}" is missing`);
    // The backup never had it. Version 1 does not say why: it also left out what it
    // could not read. If the live vault has it, that may be the only copy, whatever
    // was changed in it since, so it must not go with the rest. Only without one does
    // it come back from another file, which is what this one was when it was added.
    const live = path.join(vault, name);
    const sameContent = byContent.get(keyOf(slug, sha256));
    if ((await orIfMissing(fs.lstat(live), null))?.isFile()) {
      await stageFile(live, destination, await hashFile(live));
    } else if (sameContent !== undefined) {
      await stageFile(sameContent.file, destination, sameContent.sha256);
    } else {
      missing.push({ slug, path: name });
    }
  }
  return missing;
}

// ---------------------------------------------------------------------------
// Swapping
// ---------------------------------------------------------------------------

/** Moves every replacement into place, or none of them. */
async function swapAll(swaps: readonly Swap[]): Promise<void> {
  const undo: Array<() => Promise<unknown>> = [];
  try {
    for (const { target, hasReplacement, existed } of swaps) {
      if (existed) {
        await fs.rename(target, previous(target));
        undo.push(() => fs.rename(previous(target), target));
      }
      if (hasReplacement) {
        await fs.rename(incoming(target), target);
        undo.push(() => fs.rename(target, incoming(target)));
      }
    }
  } catch (err) {
    try {
      for (const step of undo.reverse()) await step();
    } catch {
      throw new UnfinishedRestoreError(err);
    }
    throw err;
  }
}

/** Puts back what an earlier start set aside before it was cut off. */
async function undoInterrupted(swaps: readonly Swap[]): Promise<void> {
  try {
    for (const { target, existed } of swaps) {
      const isAside = await exists(previous(target));
      if (isAside || existed === false) await clear([target]);
      if (isAside) await fs.rename(previous(target), target);
    }
  } catch (err) {
    throw new UnfinishedRestoreError(err);
  }
}

/**
 * Finishes a restore that was asked for before the restart. Resolves to whether
 * there was one, and rejects with the workspace data untouched when it cannot
 * be done, or with `UnfinishedRestoreError` when the app must not open yet.
 */
export async function applyPendingRestore(
  paths: WorkspacePaths,
  migrations: AppMigrations,
  /** Called for each file that the restored database lists and that is gone. */
  reportMissing: (file: MissingFile) => void,
): Promise<boolean> {
  const { dbPath, companiesBasePath, backupsDir } = paths;
  const requestPath = path.join(backupsDir, REQUEST_FILE);
  // One that is there but cannot be read could still change the data on the next start.
  const json = await orIfMissing(fs.readFile(requestPath, 'utf-8'), null).catch((err) => {
    throw new UnfinishedRestoreError(err);
  });
  if (json === null) return false;

  /** What cannot be removed now is tried again on the next start. */
  const cleanUp = async (swaps: readonly Swap[]) => {
    try {
      await clear(swaps.flatMap(({ target }) => [incoming(target), previous(target)]));
      await clear([requestPath]);
    } catch (err) {
      console.warn('[restore] the old data could not be removed yet:', err);
    }
  };

  let targets: string[] = [];
  let swaps: Swap[];
  let missing: MissingFile[];
  try {
    const request = JSON.parse(json) as RestoreRequest;
    if (request.isDone) {
      await cleanUp(request.swaps);
      return false;
    }
    const { backupPath, identity } = request;
    await undoInterrupted(request.swaps ?? []);

    const contents = await readBackupContents(backupPath);
    if (contents.identity !== identity) {
      throw new Error(
        `The backup in this folder is not the one you chose: ${backupPath}. It was replaced or changed since. Choose the backup again.`,
      );
    }
    // The live workspaces too: one that the backup has no files for ends up with none.
    const slugs = new Set([
      ...(await listFolders(companiesBasePath)),
      ...contents.vaults.map(({ slug }) => slug),
    ]);
    targets = [
      dbPath,
      `${dbPath}-wal`,
      `${dbPath}-shm`,
      ...[...slugs].map((slug) => vaultPath(companiesBasePath, slug)),
    ];
    await clear(targets.flatMap((target) => [incoming(target), previous(target)]));

    const newDb = incoming(dbPath);
    await stageDatabase(backupPath, contents, newDb, migrations.newest());
    missing = await stageVaults(backupPath, contents, companiesBasePath, readVaultRecords(newDb));
    // Now, because the data from before is gone by the time the app opens the database.
    migrations.run(newDb);
    await flush(newDb);

    swaps = [];
    for (const target of targets) {
      const hasReplacement = await exists(incoming(target));
      const existed = await exists(target);
      if (hasReplacement || existed) swaps.push({ target, hasReplacement, existed });
    }
    await writeRequest(backupsDir, { backupPath, identity, swaps });
    await swapAll(swaps);
  } catch (err) {
    if (err instanceof UnfinishedRestoreError) throw err;
    // One attempt per request, so a bad backup cannot get in the way of every
    // start. One that stays would be tried again, over the work done since.
    try {
      await clear([requestPath]);
    } catch (stuck) {
      throw new UnfinishedRestoreError(stuck);
    }
    await clear(targets.map(incoming)).catch(() => undefined);
    throw err;
  }

  try {
    await writeRequest(backupsDir, { isDone: true, swaps });
  } catch (err) {
    throw new UnfinishedRestoreError(err);
  }
  await cleanUp(swaps);
  for (const file of missing) reportMissing(file);
  return true;
}
