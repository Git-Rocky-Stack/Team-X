/** Finds, reads and checks the package a reference points at: a file here, or one on GitHub. */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  COMPANY_PACKAGE_MODES,
  type CompanyPackage,
  type CompanyPackageSourceRef,
  validateCompanyPackage,
} from '@team-x/shared-types';

import { createPublicFetch } from '../public-fetch.js';

import type { CompanyPortabilityServiceDeps, PackageFetchResponse } from './dependencies.js';

export const PORTABILITY_PACKAGE_VERSION = 1;
const DEFAULT_GITHUB_REF = 'main';
const DEFAULT_GITHUB_PACKAGE_PATH = 'teamx-template.teamx-package.json';
const MAX_PACKAGE_BYTES = 20_000_000;

export interface ReadPackageResult {
  packageData: CompanyPackage;
  source: CompanyPackageSourceRef;
}

function cleanGithubPath(path: string): string {
  const clean = path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/').trim();
  if (clean.length === 0) {
    throw new Error('[portability] GitHub package reference is missing a package path');
  }
  if (clean.split('/').some((part) => part === '..')) {
    throw new Error('[portability] GitHub package reference cannot contain parent segments');
  }
  return clean;
}

function githubSourceRef(input: string, owner: string, repo: string, ref: string, path: string) {
  const cleanRef = ref.trim() || DEFAULT_GITHUB_REF;
  const cleanPath = cleanGithubPath(path);
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${cleanRef}/${cleanPath}`;
  return {
    kind: 'github' as const,
    input,
    resolvedRef: `${owner}/${repo}@${cleanRef}:${cleanPath}`,
    url,
    owner,
    repo,
    ref: cleanRef,
    path: cleanPath,
  } satisfies CompanyPackageSourceRef;
}

function resolveGithubUrl(input: string): CompanyPackageSourceRef | null {
  const trimmed = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') {
    throw new Error('[portability] GitHub package URLs must use https');
  }

  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);

  if (host === 'raw.githubusercontent.com') {
    const [owner, repo, ref, ...pathParts] = parts;
    if (!owner || !repo || !ref || pathParts.length === 0) {
      throw new Error(
        '[portability] raw GitHub package URL must include owner, repo, ref, and path',
      );
    }
    return githubSourceRef(input, owner, repo, ref, pathParts.join('/'));
  }

  if (host === 'github.com') {
    const [owner, repo, flavor, ref, ...pathParts] = parts;
    if (!owner || !repo) {
      throw new Error('[portability] GitHub package URL must include owner and repo');
    }
    if (flavor !== 'blob' && flavor !== 'raw') {
      throw new Error(
        '[portability] GitHub package URL must point to /blob/<ref>/... or /raw/<ref>/...',
      );
    }
    if (!ref || pathParts.length === 0) {
      throw new Error('[portability] GitHub package URL must include a ref and package path');
    }
    return githubSourceRef(input, owner, repo, ref, pathParts.join('/'));
  }

  return null;
}

function resolveGithubShorthand(input: string): CompanyPackageSourceRef | null {
  const trimmed = input.trim();
  // Bail out on filesystem paths so they fall through to the
  // local-path branch instead of being mis-parsed as GitHub refs:
  //   - Windows drive-letter:  `C:\...`, `D:/...`
  //   - Backslash anywhere:    `...\foo\bar`
  //   - Unix absolute path:    `/var/folders/...`, `/tmp/...`, `/home/...`
  //     (without this, `/tmp/teamx-XXX/pkg.json` was parsed as
  //     `owner=tmp, repo=teamx-XXX, ref=main, path=pkg.json` and the
  //     downstream GitHub fetch returned 404 — surfaced by the cross-
  //     platform CI matrix in 2026-05-11 once Ubuntu + macOS tests
  //     finally ran)
  if (/^[a-z]:[\\/]/i.test(trimmed)) return null;
  if (trimmed.includes('\\')) return null;
  if (trimmed.startsWith('/')) return null;

  let body = trimmed;
  if (body.startsWith('gh:')) body = body.slice(3);
  if (body.startsWith('github:')) body = body.slice(7);

  let ref = DEFAULT_GITHUB_REF;
  const atRefMatch = /^([^/]+\/[^/:@]+)@([^:]+):(.+)$/.exec(body);
  if (atRefMatch) {
    const repoRef = atRefMatch[1];
    const explicitRef = atRefMatch[2];
    const path = atRefMatch[3];
    if (!repoRef || !explicitRef || !path) return null;
    const [owner, repo] = repoRef.split('/');
    if (!owner || !repo) return null;
    return githubSourceRef(input, owner, repo, explicitRef, path);
  }

  const hashIndex = body.lastIndexOf('#');
  if (hashIndex >= 0) {
    ref = body.slice(hashIndex + 1).trim() || DEFAULT_GITHUB_REF;
    body = body.slice(0, hashIndex);
  }

  const parts = body.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  if (parts.length === 2 && !trimmed.startsWith('gh:') && !trimmed.startsWith('github:')) {
    return null;
  }

  const [owner, repo, ...pathParts] = parts;
  if (!owner || !repo) return null;
  const packagePath = pathParts.length > 0 ? pathParts.join('/') : DEFAULT_GITHUB_PACKAGE_PATH;
  return githubSourceRef(input, owner, repo, ref, packagePath);
}

function resolvePackageSource(input: string): CompanyPackageSourceRef {
  const githubUrl = resolveGithubUrl(input);
  if (githubUrl) return githubUrl;
  if (/^https?:\/\//i.test(input.trim())) {
    throw new Error('[portability] only GitHub package URLs are supported');
  }

  const githubShorthand = resolveGithubShorthand(input);
  if (githubShorthand) return githubShorthand;

  const packagePath = resolve(input);
  return {
    kind: 'local-path',
    input,
    resolvedRef: packagePath,
    packagePath,
  };
}

function parsePackageJson(raw: string, sourceLabel: string): CompanyPackage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw readPackageError(
      sourceLabel,
      `invalid JSON (${error instanceof Error ? error.message : String(error)})`,
    );
  }

  const validation = validateCompanyPackage(parsed);
  if (!validation.ok) {
    throw readPackageError(sourceLabel, `invalid Team-X package (${validation.error})`);
  }
  return validation.value;
}

function packageRefFromInput(
  input: { packagePath?: string; packageRef?: string },
  operation: string,
): string {
  const ref = (input.packageRef ?? input.packagePath ?? '').trim();
  if (ref.length === 0) {
    throw new Error(`[portability] ${operation}: packagePath or packageRef is required`);
  }
  return ref;
}

function readPackageError(packagePath: string, reason: string): Error {
  return new Error(`[portability] ${packagePath}: ${reason}`);
}

export async function readPackageFromDisk(packagePath: string): Promise<CompanyPackage> {
  let raw: string;
  try {
    raw = await readFile(packagePath, 'utf8');
  } catch (error) {
    throw readPackageError(
      packagePath,
      `failed to read package (${error instanceof Error ? error.message : String(error)})`,
    );
  }

  return parsePackageJson(raw, packagePath);
}

export async function readPackageFromSource(
  input: { packagePath?: string; packageRef?: string },
  deps: Pick<CompanyPortabilityServiceDeps, 'fetch'>,
  operation: string,
): Promise<ReadPackageResult> {
  const packageRef = packageRefFromInput(input, operation);
  const source = resolvePackageSource(packageRef);

  if (source.kind === 'local-path') {
    const packagePath = source.packagePath ?? source.resolvedRef;
    return {
      packageData: await readPackageFromDisk(packagePath),
      source,
    };
  }

  const fetchPackage =
    deps.fetch ?? createPublicFetch({ maxBytes: MAX_PACKAGE_BYTES, httpsOnly: true });
  let response: PackageFetchResponse;
  try {
    response = await fetchPackage(source.url ?? source.resolvedRef, {
      headers: {
        Accept: 'application/json, text/plain;q=0.9, */*;q=0.1',
      },
    });
  } catch (error) {
    throw readPackageError(
      source.resolvedRef,
      `failed to fetch GitHub package (${error instanceof Error ? error.message : String(error)})`,
    );
  }

  if (!response.ok) {
    throw readPackageError(
      source.resolvedRef,
      `GitHub package fetch returned ${response.status} ${response.statusText}`,
    );
  }

  return {
    packageData: parsePackageJson(await response.text(), source.resolvedRef),
    source,
  };
}

export function assertImportablePackage(packageData: CompanyPackage): void {
  if (!COMPANY_PACKAGE_MODES.includes(packageData.manifest.mode)) {
    throw new Error(
      `[portability] unsupported package mode "${String(packageData.manifest.mode)}"`,
    );
  }
  if (packageData.manifest.packageVersion > PORTABILITY_PACKAGE_VERSION) {
    throw new Error(
      `[portability] package version ${packageData.manifest.packageVersion} is newer than this Team-X build supports (${PORTABILITY_PACKAGE_VERSION})`,
    );
  }
  if (!packageData.manifest.sections.includes('company')) {
    throw new Error('[portability] package is missing the required company section');
  }
}

export function assertTemplatePackage(packageData: CompanyPackage): void {
  assertImportablePackage(packageData);
  if (packageData.manifest.mode !== 'template') {
    throw new Error(
      `[portability] package "${packageData.manifest.packageId}" is not a template package`,
    );
  }
}
