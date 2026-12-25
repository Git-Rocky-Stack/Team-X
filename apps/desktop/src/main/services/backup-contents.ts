/**
 * What a backup folder holds, and whether all of it is still there:
 *   - manifest.json (version, time, sizes, and every vault file with its hash)
 *   - team-x.sqlite (one complete file, no separate log)
 *   - companies/<slug>/vault/** (vault files, same layout as the live folder)
 *
 * Version 1, made before 2026-12, has the counts and sizes but no list of files.
 */

import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { BackupManifest } from '@team-x/shared-types';
import Database from 'better-sqlite3';
import { z } from 'zod';

import { hashFile } from './file-hash.js';

const MANIFEST_FILE = 'manifest.json';
const DB_FILE = 'team-x.sqlite';
const VERSION = '2';

export const backupDbPath = (backupPath: string) => path.join(backupPath, DB_FILE);
export const backupLogPath = (backupPath: string) => `${backupDbPath(backupPath)}-wal`;

/** Names one vault file among those of every workspace. */
export const keyOf = (slug: string, name: string) => `${slug}/${name}`;

/** Where one workspace keeps its vault files, below the live or the backed-up `companies` folder. */
export const vaultPath = (companiesPath: string, slug: string) =>
  path.join(companiesPath, slug, 'vault');

export const backupCompaniesPath = (backupPath: string) => path.join(backupPath, 'companies');

const hasCode = (err: unknown, code: string) => (err as NodeJS.ErrnoException).code === code;

/** `fallback` when the path does not exist; any other failure is a real one. */
export async function orIfMissing<T, F>(work: Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await work;
  } catch (err) {
    if (hasCode(err, 'ENOENT')) return fallback;
    throw err;
  }
}

/** Copies a file. The copy can be written to, also when the original cannot. */
export async function copyWritable(source: string, destination: string, flags = 0): Promise<void> {
  await fs.copyFile(source, destination, flags);
  const { mode } = await fs.stat(destination);
  await fs.chmod(destination, mode | 0o200);
}

/**
 * Copies a file to a name that is not taken. False when it is: a disk that
 * ignores letter case finds one file by two names, and the second must not
 * replace what the first one brought.
 */
export async function copyToFreeName(source: string, destination: string): Promise<boolean> {
  try {
    await copyWritable(source, destination, constants.COPYFILE_EXCL);
    return true;
  } catch (err) {
    if (hasCode(err, 'EEXIST')) return false;
    throw err;
  }
}

export const cannotKeepBoth = (name: string) =>
  new Error(
    `"${name}" cannot be stored, because this disk already has another file by that name. The two names differ in letter case or accents only, and this disk does not tell them apart. Rename one of the files, or use another disk.`,
  );

/** The folders in `parent`, without the files that a file manager leaves between them. */
export async function listFolders(parent: string): Promise<string[]> {
  const folders: string[] = [];
  for (const name of await orIfMissing(fs.readdir(parent), [])) {
    const found = await orIfMissing(fs.stat(path.join(parent, name)), null);
    if (found?.isDirectory()) folders.push(name);
  }
  return folders;
}

/**
 * What a file manager adds to a folder that somebody looks at, and changes or
 * removes at will, and what the vault has not finished adding (`UPLOAD_PREFIX`).
 * The name of a vault file starts with its hash, so it is never one of them.
 */
const isLitter = (name: string) =>
  /^(?:\.DS_Store|\._.*|Thumbs\.db|desktop\.ini|\.upload-.*)$/i.test(path.posix.basename(name));

export const withoutLitter = <T extends { path: string }>(files: readonly T[]) =>
  files.filter((file) => !isLitter(file.path));

/** Every file below `folder`, as paths with forward slashes. A folder that does not exist has none. */
export async function listFiles(folder: string): Promise<string[]> {
  const entries = await orIfMissing(
    fs.readdir(folder, { recursive: true, withFileTypes: true }),
    [],
  );
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((name) => name.split(path.sep).join('/'))
    .sort();
}

// ---------------------------------------------------------------------------
// The manifest
// ---------------------------------------------------------------------------

/** The manifest may come from another computer, so a name in it must not lead anywhere else. */
const segments = (name: string) => name.split(/[\\/]/);
const isInnerPath = (name: string) => !segments(name).includes('..');
const isFolderName = (name: string) => segments(name).length === 1 && name !== '.' && name !== '..';

const count = z.number().int().nonnegative();
const summarySchema = z.object({
  version: z.string(),
  createdAt: z.string(),
  appVersion: z.string(),
  companyCount: count,
  fileCount: count,
  totalSizeBytes: count,
  dbSizeBytes: count,
}) satisfies z.ZodType<BackupManifest>;
const fileSchema = z.object({
  path: z.string().min(1).refine(isInnerPath),
  sizeBytes: count,
  sha256: z.string(),
});
const listSchema = z.object({
  dbSha256: z.string(),
  vaults: z.array(
    z.object({
      slug: z.string().min(1).refine(isFolderName),
      files: z.array(fileSchema),
      /** Listed in the database, but no longer on the disk when the backup was made. */
      absent: z.array(z.string()).default([]),
      /** Other names in the database that led to one of `files` where the backup was made. */
      aliases: z.array(z.object({ path: z.string(), sameAs: z.string() })).default([]),
    }),
  ),
});

export type VaultFileEntry = z.infer<typeof fileSchema>;
type FileList = z.infer<typeof listSchema>;
export type VaultList = FileList['vaults'][number];

async function readManifestText(backupPath: string): Promise<{ text: string; json: unknown }> {
  try {
    const text = await fs.readFile(path.join(backupPath, MANIFEST_FILE), 'utf-8');
    return { text, json: JSON.parse(text) };
  } catch {
    return { text: '', json: null };
  }
}

/** The manifest without its list of files. Null when it is missing or cannot be read. */
export async function readManifest(backupPath: string): Promise<BackupManifest | null> {
  return summarySchema.safeParse((await readManifestText(backupPath)).json).data ?? null;
}

/** Written last, so a folder with a manifest is a finished backup. */
export async function writeManifest(
  backupPath: string,
  made: Pick<BackupManifest, 'createdAt' | 'appVersion' | 'companyCount' | 'dbSizeBytes'>,
  list: FileList,
): Promise<BackupManifest> {
  const files = list.vaults.flatMap((vault) => vault.files);
  const manifest: BackupManifest = {
    version: VERSION,
    createdAt: made.createdAt,
    appVersion: made.appVersion,
    companyCount: made.companyCount,
    fileCount: files.length,
    totalSizeBytes: files.reduce((total, file) => total + file.sizeBytes, made.dbSizeBytes),
    dbSizeBytes: made.dbSizeBytes,
  };
  const json = JSON.stringify({ ...manifest, ...list }, null, 2);
  await fs.writeFile(path.join(backupPath, MANIFEST_FILE), json);
  return manifest;
}

// ---------------------------------------------------------------------------
// The contents
// ---------------------------------------------------------------------------

export interface BackupContents {
  /**
   * Differs between any two backups, so that one which has been put in the place
   * of another is noticed. The manifest names every file with its hash. Version 1
   * has no hashes, so there the files themselves count as well.
   */
  identity: string;
  /**
   * What to copy, by the hash that the copy must have. Version 2 lists what was
   * backed up. Version 1 does not, so there it is what the files hold now, and
   * whether they were damaged before is still to be checked (`isListed`).
   */
  dbSha256: string;
  /** Version 1 may keep recent rows in a separate log. Null when there is none to copy. */
  logSha256: string | null;
  /** By workspace. A workspace without files may be left out. */
  vaults: Array<{ slug: string; files: VaultFileEntry[] }>;
  /** Whether the hashes are from when the backup was made. */
  isListed: boolean;
  /**
   * False when the sizes of a version 1 backup do not add up exactly. Then only
   * its database can tell whether a vault file is missing or cut short.
   */
  addsUp: boolean;
  /**
   * The files (`keyOf`) that were already gone when the backup was made, so the
   * database may list them although the backup lacks them. Null in version 1,
   * which does not say.
   */
  absent: ReadonlySet<string> | null;
  /** By each other name (`keyOf`) of a file, the one that the file is listed by. */
  aliases: ReadonlyMap<string, string>;
}

export const incomplete = (what: string) =>
  new Error(`This backup is not complete, so it cannot be restored: ${what}. Copy it again.`);

const sizeOf = async (file: string) => (await orIfMissing(fs.stat(file), null))?.size ?? null;

/**
 * Version 1 says how much there was, so what is there has to add up to it. It
 * also counted what a file manager had left in the vault, and that may have
 * changed since. So a sum that is off is accepted if such files can explain it.
 */
async function readUnlistedVaults(
  backupPath: string,
  manifest: BackupManifest,
): Promise<Pick<BackupContents, 'vaults' | 'addsUp'>> {
  const companies = backupCompaniesPath(backupPath);
  const found: Array<{ slug: string; path: string; sizeBytes: number }> = [];
  for (const slug of await listFolders(companies)) {
    const vault = vaultPath(companies, slug);
    for (const name of await listFiles(vault)) {
      found.push({ slug, path: name, sizeBytes: (await sizeOf(path.join(vault, name))) ?? 0 });
    }
  }

  const { fileCount } = manifest;
  const expectedBytes = manifest.totalSizeBytes - manifest.dbSizeBytes;
  const bytesOf = (files: typeof found) =>
    files.reduce((total, { sizeBytes }) => total + sizeBytes, 0);
  const files = withoutLitter(found);
  const addsUp = [found, files].some(
    (counted) => counted.length === fileCount && bytesOf(counted) === expectedBytes,
  );
  const canBeLitter =
    files.length < fileCount && fileCount <= found.length && bytesOf(files) <= expectedBytes;
  if (!addsUp && !canBeLitter) {
    throw incomplete(`it should hold ${fileCount} vault files of ${expectedBytes} bytes`);
  }

  const vaults: BackupContents['vaults'] = [];
  for (const slug of new Set(files.map((file) => file.slug))) {
    const entries: VaultFileEntry[] = [];
    for (const { path: name, sizeBytes } of files.filter((file) => file.slug === slug)) {
      const sha256 = await hashFile(path.join(vaultPath(companies, slug), name));
      entries.push({ path: name, sizeBytes, sha256 });
    }
    vaults.push({ slug, files: entries });
  }
  return { vaults, addsUp };
}
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

async function readVersion1(
  backupPath: string,
  manifestText: string,
  manifest: BackupManifest,
): Promise<BackupContents> {
  const { vaults, addsUp } = await readUnlistedVaults(backupPath, manifest);
  const database = backupDbPath(backupPath);
  const dbSha256 = await hashFile(database);
  const logSha256 = await orIfMissing(hashFile(backupLogPath(backupPath)), null);
  const files = vaults.flatMap((vault) =>
    vault.files.map((file) => `${keyOf(vault.slug, file.path)}:${file.sha256}`),
  );
  return {
    identity: digest(JSON.stringify([manifestText, dbSha256, logSha256, files.sort()])),
    dbSha256,
    logSha256,
    vaults,
    isListed: false,
    addsUp,
    absent: null,
    aliases: new Map(),
  };
}

/** Rejects a list that does not hold what the manifest counted when it was written. */
function checkList({ vaults }: FileList, manifest: BackupManifest): void {
  const files = vaults.flatMap(({ slug, files }) =>
    files.map(({ path: name, sizeBytes }) => ({ key: keyOf(slug, name), sizeBytes })),
  );
  const bytes = files.reduce((total, { sizeBytes }) => total + sizeBytes, manifest.dbSizeBytes);
  const isWhole =
    files.length === manifest.fileCount &&
    new Set(files.map(({ key }) => key)).size === files.length &&
    bytes === manifest.totalSizeBytes;
  if (!isWhole) throw incomplete('its list of files does not match what was backed up');
}

/** Rejects, with a reason for the person, unless every file is there in its full size. */
export async function readBackupContents(backupPath: string): Promise<BackupContents> {
  const { text, json } = await readManifestText(backupPath);
  const manifest = summarySchema.safeParse(json).data;
  if (!manifest) throw new Error(`This folder is not a Team-X backup: ${backupPath}`);
  if (!['1', VERSION].includes(manifest.version)) {
    throw new Error(
      'This backup was made by a newer version of Team-X. Update Team-X to restore it.',
    );
  }
  if ((await sizeOf(backupDbPath(backupPath))) !== manifest.dbSizeBytes) {
    throw incomplete('the database is missing or cut short');
  }
  if (manifest.version === '1') return readVersion1(backupPath, text, manifest);

  const list = listSchema.safeParse(json).data;
  if (!list) throw new Error(`This folder is not a Team-X backup: ${backupPath}`);
  checkList(list, manifest);
  const vaults = list.vaults.map(({ slug, files }) => ({ slug, files: withoutLitter(files) }));
  for (const { slug, files } of vaults) {
    const vault = vaultPath(backupCompaniesPath(backupPath), slug);
    for (const file of files) {
      if ((await sizeOf(path.join(vault, file.path))) !== file.sizeBytes) {
        throw incomplete(`"${file.path}" of the workspace "${slug}" is missing or cut short`);
      }
    }
  }
  const absent = new Set(
    list.vaults.flatMap(({ slug, absent: names }) => names.map((name) => keyOf(slug, name))),
  );
  const aliases = new Map(
    list.vaults.flatMap(({ slug, aliases: names }) =>
      names.map((name) => [keyOf(slug, name.path), keyOf(slug, name.sameAs)] as const),
    ),
  );
  const { dbSha256 } = list;
  return {
    identity: digest(text),
    dbSha256,
    logSha256: null,
    vaults,
    isListed: true,
    addsUp: true,
    absent,
    aliases,
  };
}

// ---------------------------------------------------------------------------
// The database
// ---------------------------------------------------------------------------

/** A vault file as the database lists it. */
export interface VaultRecord {
  slug: string;
  path: string;
  sha256: string;
  /** Of the file as it was added. A person can edit it in the vault later. */
  sizeBytes: number;
}

/** The vault files that a copy of the database lists. The copy must not be the live one. */
export function readVaultRecords(dbCopy: string): VaultRecord[] {
  const db = new Database(dbCopy, { fileMustExist: true });
  try {
    // The oldest backups are from before the vault.
    const hasVault = db.prepare("select 1 from sqlite_master where name = 'file_vault'").get();
    if (!hasVault) return [];
    const rows = db
      .prepare(
        `select companies.slug, file_vault.vault_path as path, file_vault.sha256,
                file_vault.size_bytes as sizeBytes
         from file_vault join companies on companies.id = file_vault.company_id`,
      )
      .all() as VaultRecord[];
    return rows
      .filter((row) => isFolderName(row.slug) && isInnerPath(row.path))
      .map((row) => ({ ...row, path: segments(row.path).join('/') }));
  } finally {
    db.close();
  }
}
