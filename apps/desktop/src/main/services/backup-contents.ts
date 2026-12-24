/**
 * What a backup folder holds, and whether all of it is still there:
 *   - manifest.json (version, time, sizes, and every vault file with its hash)
 *   - team-x.sqlite (one complete file, no separate log)
 *   - companies/<slug>/vault/** (vault files, same layout as the live folder)
 *
 * Version 1, made before 2026-12, has the counts and sizes but no list of files.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { BackupManifest } from '@team-x/shared-types';
import Database from 'better-sqlite3';
import { z } from 'zod';

const MANIFEST_FILE = 'manifest.json';
const DB_FILE = 'team-x.sqlite';
const VERSION = '2';

export const backupDbPath = (backupPath: string) => path.join(backupPath, DB_FILE);

/** Where one workspace keeps its vault files, below the live or the backed-up `companies` folder. */
export const vaultPath = (companiesPath: string, slug: string) =>
  path.join(companiesPath, slug, 'vault');

export const backupCompaniesPath = (backupPath: string) => path.join(backupPath, 'companies');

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

/** The folders in `parent`, without the files that a file manager leaves between them. */
export async function listFolders(parent: string): Promise<string[]> {
  const folders: string[] = [];
  for (const name of await orIfMissing(fs.readdir(parent), [])) {
    const found = await orIfMissing(fs.stat(path.join(parent, name)), null);
    if (found?.isDirectory()) folders.push(name);
  }
  return folders;
}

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
    z.object({ slug: z.string().min(1).refine(isFolderName), files: z.array(fileSchema) }),
  ),
});

export type VaultFileEntry = z.infer<typeof fileSchema>;
type FileList = z.infer<typeof listSchema>;

async function readManifestJson(backupPath: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(path.join(backupPath, MANIFEST_FILE), 'utf-8'));
  } catch {
    return null;
  }
}

/** The manifest without its list of files. Null when it is missing or cannot be read. */
export async function readManifest(backupPath: string): Promise<BackupManifest | null> {
  return summarySchema.safeParse(await readManifestJson(backupPath)).data ?? null;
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
  /** Null in a version 1 backup, as are the hashes of its files. */
  dbSha256: string | null;
  /** By workspace. A workspace without files may be left out. */
  vaults: Array<{ slug: string; files: Array<{ path: string; sha256: string | null }> }>;
}

const incomplete = (what: string) =>
  new Error(`This backup is not complete, so it cannot be restored: ${what}. Copy it again.`);

const sizeOf = async (file: string) => (await orIfMissing(fs.stat(file), null))?.size ?? null;

/** What a file manager may have added to a backup that was copied or looked at. */
const isLitter = (name: string) =>
  /^(?:\.DS_Store|\._.*|Thumbs\.db|desktop\.ini)$/i.test(path.posix.basename(name));

/** Version 1 says how much there was, so what is there has to add up to it. */
async function readUnlistedVaults(
  backupPath: string,
  manifest: BackupManifest,
): Promise<BackupContents['vaults']> {
  const companies = backupCompaniesPath(backupPath);
  const found: Array<{ slug: string; name: string; size: number }> = [];
  for (const slug of await listFolders(companies)) {
    const vault = vaultPath(companies, slug);
    for (const name of await listFiles(vault)) {
      found.push({ slug, name, size: (await sizeOf(path.join(vault, name))) ?? 0 });
    }
  }

  const expectedBytes = manifest.totalSizeBytes - manifest.dbSizeBytes;
  const addsUp = (files: typeof found) =>
    files.length === manifest.fileCount &&
    files.reduce((total, { size }) => total + size, 0) === expectedBytes;
  const files = [found, found.filter(({ name }) => !isLitter(name))].find(addsUp);
  if (!files) {
    throw incomplete(`it should hold ${manifest.fileCount} vault files of ${expectedBytes} bytes`);
  }

  const slugs = [...new Set(files.map(({ slug }) => slug))];
  return slugs.map((slug) => ({
    slug,
    files: files
      .filter((file) => file.slug === slug)
      .map(({ name }) => ({ path: name, sha256: null })),
  }));
}

/** Rejects, with a reason for the person, unless every file is there in its full size. */
export async function readBackupContents(backupPath: string): Promise<BackupContents> {
  const json = await readManifestJson(backupPath);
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
  if (manifest.version === '1') {
    return { dbSha256: null, vaults: await readUnlistedVaults(backupPath, manifest) };
  }

  const list = listSchema.safeParse(json).data;
  if (!list) throw new Error(`This folder is not a Team-X backup: ${backupPath}`);
  for (const { slug, files } of list.vaults) {
    const vault = vaultPath(backupCompaniesPath(backupPath), slug);
    for (const file of files) {
      if ((await sizeOf(path.join(vault, file.path))) !== file.sizeBytes) {
        throw incomplete(`"${file.path}" of the workspace "${slug}" is missing or cut short`);
      }
    }
  }
  return list;
}

// ---------------------------------------------------------------------------
// The database
// ---------------------------------------------------------------------------

/** A vault file as the database lists it. */
export interface VaultRecord {
  slug: string;
  path: string;
  sha256: string;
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
        `select companies.slug, file_vault.vault_path as path, file_vault.sha256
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
