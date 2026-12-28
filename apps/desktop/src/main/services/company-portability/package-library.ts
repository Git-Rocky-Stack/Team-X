/** The folder on this machine where exports and templates are kept. */

import { mkdir, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type {
  CompanyPackage,
  CompanyPackageMode,
  CompanyTemplateSummary,
} from '@team-x/shared-types';

import { readPackageFromDisk } from './package-source.js';

export function exportFileName(slug: string, mode: CompanyPackageMode, now: Date): string {
  const timestamp = now.toISOString().replace(/[:.]/g, '-');
  const flavor = mode === 'template' ? 'template' : 'workspace';
  return `${slug}-${flavor}-${timestamp}.teamx-package.json`;
}

export async function uniquePackagePath(directory: string, fileName: string): Promise<string> {
  const extension = '.teamx-package.json';
  const entries = new Set(await readdir(directory));
  if (!entries.has(fileName)) {
    return join(directory, fileName);
  }
  const stem = fileName.endsWith(extension) ? fileName.slice(0, -extension.length) : fileName;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${stem}-${index}${extension}`;
    if (!entries.has(candidate)) {
      return join(directory, candidate);
    }
  }
  throw new Error(`[portability] unable to allocate a unique package filename for "${fileName}"`);
}

function portabilityLibraryDir(exportRootDir: string): string {
  return resolve(exportRootDir);
}

export function templateLibraryDir(exportRootDir: string): string {
  return join(portabilityLibraryDir(exportRootDir), 'templates');
}

export function exportDestinationDir(exportRootDir: string, mode: CompanyPackageMode): string {
  return mode === 'template'
    ? templateLibraryDir(exportRootDir)
    : portabilityLibraryDir(exportRootDir);
}

export function buildTemplateSummary(
  packagePath: string,
  packageData: CompanyPackage,
): CompanyTemplateSummary {
  return {
    packagePath,
    manifest: packageData.manifest,
    company: packageData.company,
    employeeCount: packageData.employees?.length ?? 0,
    runtimeProfileCount: packageData.autonomy?.runtimeProfiles?.length ?? 0,
    routineCount: packageData.autonomy?.routines?.length ?? 0,
    extensionCount: packageData.extensions?.extensions?.length ?? 0,
    starterAssetCount: packageData.starterAssets?.length ?? 0,
  };
}

export async function listTemplateSummariesFromDisk(
  exportRootDir: string,
): Promise<CompanyTemplateSummary[]> {
  const libraryDir = templateLibraryDir(exportRootDir);
  await mkdir(libraryDir, { recursive: true });
  const entries = await readdir(libraryDir, { withFileTypes: true });
  const summaries: CompanyTemplateSummary[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.teamx-package.json')) continue;
    const packagePath = join(libraryDir, entry.name);
    try {
      const packageData = await readPackageFromDisk(packagePath);
      if (packageData.manifest.mode !== 'template') continue;
      summaries.push(buildTemplateSummary(packagePath, packageData));
    } catch (error) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(`[portability] skipping invalid template package at ${packagePath}:`, error);
      }
    }
  }

  return summaries.sort((left, right) =>
    right.manifest.exportedAt.localeCompare(left.manifest.exportedAt),
  );
}
