/**
 * Reads a skill from where it is offered (a folder, GitHub, a public address)
 * and takes the copy that is installed.
 */

import type { Stats } from 'node:fs';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { hasHidden, isPlainPermission, leadsOut, withoutHidden } from './readable-text.js';

/** The part of `fetch` that reading a skill needs. */
export type SkillFetch = (
  address: string,
  request: { headers: Record<string, string> },
) => Promise<Response>;

export interface ParsedSkillManifest {
  name: string;
  slug: string;
  version: string | null;
  description: string | null;
  promptFile: string;
  instructionFiles: string[];
  toolRecommendations: string[];
  requestedCapabilities: string[];
  requestedPaths: string[];
}

export interface LoadedSkillSource {
  manifest: ParsedSkillManifest;
  snapshotTo(targetDir: string): Promise<void>;
  sourceMetadata: Record<string, unknown>;
}

const MANIFEST_FILE_CANDIDATES = ['teamx-skill.json', 'team-x-skill.json'] as const;
const MAX_INSTRUCTION_FILES = 100;
function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function assertReadable(what: string, ...values: string[]): void {
  if (values.some(hasHidden)) {
    throw new Error(`[skills] ${what} of this skill has characters that nobody sees`);
  }
}

function assertDirect(folder: string): void {
  if (leadsOut(folder)) {
    throw new Error(
      `[skills] this skill asks for ${folder}. A skill must name the folder itself, without "..".`,
    );
  }
}

function assertPlain(permission: string): void {
  if (!isPlainPermission(permission)) {
    throw new Error(
      `[skills] this skill asks for the permission "${permission}". The name of a permission is * or starts with a letter or a digit, and holds only letters, digits, spaces, and . _ : -`,
    );
  }
}

function ensureNonEmptyString(value: unknown, label: string): string {
  const next = typeof value === 'string' ? value.trim() : '';
  if (next.length === 0) {
    throw new Error(`[skills] ${label} is required`);
  }
  return next;
}

function dedupeStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const texts = values.flatMap((value) => (typeof value === 'string' ? [value.trim()] : []));
  return [...new Set(texts)].filter(Boolean);
}

function normalizeRelativeFilePath(value: string, label: string): string {
  const normalized = value.replace(/\\/g, '/').trim();
  if (normalized.length === 0) {
    throw new Error(`[skills] ${label} is required`);
  }
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('//') ||
    normalized.startsWith('../') ||
    normalized.includes('/../') ||
    /^[a-z][a-z0-9+.-]*:/i.test(normalized)
  ) {
    throw new Error(`[skills] ${label} must stay within the skill root`);
  }
  return normalized;
}

function parseSkillManifest(raw: string): ParsedSkillManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `[skills] skill manifest is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('[skills] skill manifest must be a JSON object');
  }

  const manifest = parsed as Record<string, unknown>;
  const name = ensureNonEmptyString(manifest.name, 'manifest.name');
  const promptFile = normalizeRelativeFilePath(
    ensureNonEmptyString(manifest.promptFile, 'manifest.promptFile'),
    'manifest.promptFile',
  );
  const instructionFiles = dedupeStrings(manifest.instructionFiles).map((path) =>
    normalizeRelativeFilePath(path, 'manifest.instructionFiles'),
  );
  const requestedCapabilities = dedupeStrings(manifest.requestedCapabilities);
  const requestedPaths = dedupeStrings(manifest.requestedPaths);
  assertReadable('The name', name);
  assertReadable('A permission', ...requestedCapabilities, ...requestedPaths);
  requestedCapabilities.forEach(assertPlain);
  requestedPaths.forEach(assertDirect);
  const description =
    typeof manifest.description === 'string' ? manifest.description.replace(/\s+/g, ' ') : '';
  const slugValue =
    typeof manifest.slug === 'string' && manifest.slug.trim().length > 0
      ? manifest.slug.trim()
      : slugify(name);

  return {
    name,
    slug: slugify(slugValue),
    version: typeof manifest.version === 'string' ? manifest.version.trim() || null : null,
    description: withoutHidden(description).trim() || null,
    promptFile,
    instructionFiles: instructionFiles.filter((path) => path !== promptFile),
    toolRecommendations: dedupeStrings(manifest.toolRecommendations),
    requestedCapabilities,
    requestedPaths,
  };
}

/** Each file has a size limit, so a limit on their number bounds the whole download. */
function assertFileCount({ instructionFiles }: ParsedSkillManifest): void {
  if (instructionFiles.length > MAX_INSTRUCTION_FILES) {
    throw new Error(
      `[skills] this skill lists ${instructionFiles.length} files. The most Team-X downloads for one skill is ${MAX_INSTRUCTION_FILES}.`,
    );
  }
}

function assertWithinRoot(root: string, candidate: string, label: string): void {
  const rel = relative(root, candidate);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`[skills] ${label} must stay within the skill root`);
  }
}

async function ensureDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

/** Writes what was read, so the installed copy is exactly what was checked. */
function snapshotOf(
  manifestFileName: string,
  manifestRaw: string,
  files: ReadonlyMap<string, string>,
): LoadedSkillSource['snapshotTo'] {
  return async (targetDir) => {
    await ensureDirectory(targetDir);
    await writeFile(join(targetDir, manifestFileName), manifestRaw, 'utf8');
    for (const [relativePath, text] of files) {
      const targetPath = join(targetDir, relativePath);
      await ensureDirectory(dirname(targetPath));
      await writeFile(targetPath, text, 'utf8');
    }
  };
}

export async function loadLocalSkillSource(folderPath: string): Promise<LoadedSkillSource> {
  const root = resolve(folderPath);
  let sourceStats: Stats;
  try {
    sourceStats = await stat(root);
  } catch (err) {
    if ((err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      throw new Error(`[skills] local skill folder not found: ${root}`);
    }
    throw err;
  }
  if (!sourceStats.isDirectory()) {
    throw new Error(`[skills] local skill path must be a directory: ${root}`);
  }
  const realRoot = await realpath(root);

  /** Reads a file of the skill. A link in the folder could lead to any file on this computer. */
  async function readWithin(relativePath: string): Promise<string> {
    const path = resolve(root, relativePath);
    assertWithinRoot(root, path, relativePath);
    const realPath = await realpath(path);
    assertWithinRoot(realRoot, realPath, relativePath);
    return readFile(realPath, 'utf8');
  }
  const missing = (err: unknown) => (err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';

  let manifestFileName: string | null = null;
  let manifestRaw = '';
  for (const candidate of MANIFEST_FILE_CANDIDATES) {
    try {
      manifestRaw = await readWithin(candidate);
      manifestFileName = candidate;
      break;
    } catch (err) {
      if (!missing(err)) throw err;
    }
  }
  if (manifestFileName === null) {
    throw new Error('[skills] local skill folder is missing teamx-skill.json or team-x-skill.json');
  }

  const manifest = parseSkillManifest(manifestRaw);
  const files = new Map<string, string>();
  for (const relativePath of [manifest.promptFile, ...manifest.instructionFiles]) {
    try {
      files.set(relativePath, await readWithin(relativePath));
    } catch (err) {
      if (missing(err)) throw new Error(`[skills] missing referenced file: ${relativePath}`);
      throw err;
    }
  }

  return {
    manifest,
    snapshotTo: snapshotOf(manifestFileName, manifestRaw, files),
    sourceMetadata: {
      origin: 'local',
      folderPath: root,
    },
  };
}

interface GitHubSourceRef {
  owner: string;
  repo: string;
  ref: string | null;
  basePath: string;
  manifestPath?: string;
  originalUrl: string;
}

function parseGitHubSourceUrl(sourceUrl: string): GitHubSourceRef {
  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new Error('[skills] GitHub source must be a valid URL');
  }

  if (url.hostname === 'raw.githubusercontent.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 5) {
      throw new Error('[skills] raw GitHub skill URL must point at a manifest file');
    }
    const [owner, repo, ref, ...rest] = parts;
    if (!owner || !repo || !ref) {
      throw new Error('[skills] raw GitHub skill URL is missing owner, repo, or ref');
    }
    return {
      owner,
      repo: repo.replace(/\.git$/i, ''),
      ref,
      basePath: dirname(rest.join('/')).replace(/\\/g, '/').replace(/^\.$/, ''),
      manifestPath: rest.join('/'),
      originalUrl: sourceUrl,
    };
  }

  if (url.hostname !== 'github.com') {
    throw new Error('[skills] only github.com skill sources are supported');
  }

  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('[skills] GitHub source must include owner and repo');
  }

  const [owner, repoRaw, mode, ref, ...rest] = parts;
  if (!owner || !repoRaw) {
    throw new Error('[skills] GitHub source must include owner and repo');
  }
  const repo = repoRaw.replace(/\.git$/i, '');

  if (!mode) {
    return { owner, repo, ref: null, basePath: '', originalUrl: sourceUrl };
  }

  if (mode === 'tree') {
    return {
      owner,
      repo,
      ref: ref ?? null,
      basePath: rest.join('/'),
      originalUrl: sourceUrl,
    };
  }

  if (mode === 'blob') {
    const manifestPath = rest.join('/');
    return {
      owner,
      repo,
      ref: ref ?? null,
      basePath: dirname(manifestPath).replace(/\\/g, '/').replace(/^\.$/, ''),
      manifestPath,
      originalUrl: sourceUrl,
    };
  }

  return { owner, repo, ref: null, basePath: '', originalUrl: sourceUrl };
}

async function loadGitHubSkillSource(
  sourceUrl: string,
  fetchFn: SkillFetch,
): Promise<LoadedSkillSource> {
  const parsed = parseGitHubSourceUrl(sourceUrl);
  const headers = { 'User-Agent': 'Team-X Desktop' };

  async function fetchJson<T>(url: string): Promise<T> {
    const response = await fetchFn(url, { headers });
    if (!response.ok) {
      if (response.status === 404) {
        throw new Error(`[skills] GitHub resource not found: ${url}`);
      }
      throw new Error(`[skills] GitHub request failed (${response.status}) for ${url}`);
    }
    return (await response.json()) as T;
  }

  const repoInfo = await fetchJson<{ default_branch: string }>(
    `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`,
  ).catch((err) => {
    if (err instanceof Error && err.message.includes('GitHub resource not found')) {
      throw new Error(`[skills] GitHub repository not found: ${parsed.owner}/${parsed.repo}`);
    }
    throw err;
  });
  const resolvedRef = parsed.ref ?? repoInfo.default_branch;
  const commit = await fetchJson<{ sha: string }>(
    `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits/${encodeURIComponent(resolvedRef)}`,
  );

  async function fetchFile(path: string): Promise<string> {
    const nextPath = path.replace(/^\/+/, '');
    const response = await fetchJson<{ type: string; content?: string; encoding?: string }>(
      `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/contents/${nextPath}?ref=${encodeURIComponent(resolvedRef)}`,
    ).catch((err) => {
      if (err instanceof Error && err.message.includes('GitHub resource not found')) {
        throw new Error(`[skills] GitHub skill file not found: ${nextPath}`);
      }
      throw err;
    });
    if (response.type !== 'file' || typeof response.content !== 'string') {
      throw new Error(`[skills] GitHub path is not a file: ${nextPath}`);
    }
    if (response.encoding !== 'base64') {
      throw new Error(`[skills] unsupported GitHub file encoding for ${nextPath}`);
    }
    return Buffer.from(response.content.replace(/\n/g, ''), 'base64').toString('utf8');
  }

  let manifestPath = parsed.manifestPath;
  let manifestFileName: string = MANIFEST_FILE_CANDIDATES[0];
  let manifestRaw: string | null = null;

  if (manifestPath) {
    manifestRaw = await fetchFile(manifestPath);
    manifestFileName = manifestPath.split('/').pop() ?? MANIFEST_FILE_CANDIDATES[0];
  } else {
    for (const candidate of MANIFEST_FILE_CANDIDATES) {
      const nextPath = [parsed.basePath, candidate].filter(Boolean).join('/');
      try {
        manifestRaw = await fetchFile(nextPath);
        manifestPath = nextPath;
        manifestFileName = candidate;
        break;
      } catch {
        // Try the next manifest location.
      }
    }
  }

  if (!manifestRaw || !manifestPath) {
    throw new Error(
      '[skills] GitHub skill source is missing teamx-skill.json or team-x-skill.json',
    );
  }
  const resolvedManifestRaw = manifestRaw;

  const manifest = parseSkillManifest(resolvedManifestRaw);
  assertFileCount(manifest);
  const basePath = parsed.basePath;
  const fileMap = new Map<string, string>();
  const referencedFiles = [manifest.promptFile, ...manifest.instructionFiles];
  for (const relativePath of referencedFiles) {
    const nextPath = [basePath, relativePath].filter(Boolean).join('/');
    fileMap.set(relativePath, await fetchFile(nextPath));
  }

  return {
    manifest,
    snapshotTo: snapshotOf(manifestFileName, resolvedManifestRaw, fileMap),
    sourceMetadata: {
      origin: 'github',
      sourceUrl: parsed.originalUrl,
      owner: parsed.owner,
      repo: parsed.repo,
      ref: resolvedRef,
      commitSha: commit.sha,
      basePath,
      manifestPath,
    },
  };
}

interface LoadedRemoteSkillSource {
  sourceKind: 'github' | 'url';
  source: LoadedSkillSource;
}

function isGitHubSourceUrl(sourceUrl: string): boolean {
  try {
    const url = new URL(sourceUrl);
    return url.hostname === 'github.com' || url.hostname === 'raw.githubusercontent.com';
  } catch {
    return false;
  }
}

function assertPublicSkillUrl(sourceUrl: string): URL {
  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new Error('[skills] public skill URL must be a valid URL');
  }
  if (url.protocol !== 'https:') {
    throw new Error('[skills] public skill URL must use https');
  }
  if (url.username || url.password) {
    throw new Error('[skills] public skill URL must not include credentials');
  }
  return url;
}

function manifestFileNameFromUrl(url: URL): string {
  return url.pathname.split('/').filter(Boolean).pop() ?? MANIFEST_FILE_CANDIDATES[0];
}

function manifestCandidateUrls(sourceUrl: string): URL[] {
  const url = assertPublicSkillUrl(sourceUrl);
  const fileName = manifestFileNameFromUrl(url).toLowerCase();
  if (MANIFEST_FILE_CANDIDATES.includes(fileName as (typeof MANIFEST_FILE_CANDIDATES)[number])) {
    return [url];
  }

  const folderUrl = new URL(url.toString());
  folderUrl.search = '';
  folderUrl.hash = '';
  if (!folderUrl.pathname.endsWith('/')) {
    folderUrl.pathname = `${folderUrl.pathname.replace(/\/+$/, '')}/`;
  }
  return MANIFEST_FILE_CANDIDATES.map((candidate) => new URL(candidate, folderUrl));
}

async function loadPublicUrlSkillSource(
  sourceUrl: string,
  fetchFn: SkillFetch,
): Promise<LoadedSkillSource> {
  const headers = { Accept: 'application/json,text/plain,*/*', 'User-Agent': 'Team-X Desktop' };

  async function fetchText(url: URL, missingMessage: string): Promise<string> {
    const response = await fetchFn(url.toString(), { headers });
    if (!response.ok) {
      if (response.status === 404) {
        throw new Error(missingMessage);
      }
      throw new Error(`[skills] public URL request failed (${response.status}) for ${url}`);
    }
    return response.text();
  }

  let manifestUrl: URL | null = null;
  let manifestRaw: string | null = null;
  for (const candidate of manifestCandidateUrls(sourceUrl)) {
    try {
      manifestRaw = await fetchText(
        candidate,
        `[skills] public skill manifest not found: ${candidate}`,
      );
      manifestUrl = candidate;
      break;
    } catch (err) {
      if (err instanceof Error && err.message.includes('public skill manifest not found')) {
        continue;
      }
      throw err;
    }
  }

  if (!manifestUrl || manifestRaw === null) {
    throw new Error('[skills] public skill URL is missing teamx-skill.json or team-x-skill.json');
  }

  const manifest = parseSkillManifest(manifestRaw);
  assertFileCount(manifest);
  const manifestFileName = manifestFileNameFromUrl(manifestUrl);
  const baseUrl = new URL('.', manifestUrl);
  const fileMap = new Map<string, string>();
  const referencedFiles = [manifest.promptFile, ...manifest.instructionFiles];
  for (const relativePath of referencedFiles) {
    const fileUrl = new URL(relativePath, baseUrl);
    fileMap.set(
      relativePath,
      await fetchText(fileUrl, `[skills] public skill file not found: ${relativePath}`),
    );
  }

  return {
    manifest,
    snapshotTo: snapshotOf(manifestFileName, manifestRaw, fileMap),
    sourceMetadata: {
      origin: 'url',
      sourceUrl,
      manifestUrl: manifestUrl.toString(),
    },
  };
}

export async function loadRemoteSkillSource(
  sourceUrl: string,
  fetchFn: SkillFetch,
): Promise<LoadedRemoteSkillSource> {
  if (isGitHubSourceUrl(sourceUrl)) {
    return {
      sourceKind: 'github',
      source: await loadGitHubSkillSource(sourceUrl, fetchFn),
    };
  }
  return {
    sourceKind: 'url',
    source: await loadPublicUrlSkillSource(sourceUrl, fetchFn),
  };
}
