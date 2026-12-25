/** Moves workspaces in and out as packages, and keeps the templates on this machine. */

import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  type CompanyImportPreview,
  type CompanyPackageMode,
  type CompanySettings,
  type CompanyTemplateSummary,
  validateCompanyPackage,
} from '@team-x/shared-types';

import { parseCompanySettings } from '../db/json-columns.js';

import type {
  CompanyPortabilityServiceDeps,
  ExportCompanyPackageInput,
  ExportCompanyPackageResult,
  ImportCompanyPackageInput,
  ImportCompanyPackageResult,
} from './company-portability/dependencies.js';
import { buildCompanyPackage } from './company-portability/export-package.js';
import { importPackage } from './company-portability/import-package.js';
import { buildImportPreview } from './company-portability/import-preview.js';
import {
  buildTemplateSummary,
  exportDestinationDir,
  exportFileName,
  listTemplateSummariesFromDisk,
  templateLibraryDir,
  uniquePackagePath,
} from './company-portability/package-library.js';
import {
  assertImportablePackage,
  assertTemplatePackage,
  readPackageFromSource,
} from './company-portability/package-source.js';

export type { CompanyPortabilityServiceDeps } from './company-portability/dependencies.js';
export { PORTABILITY_REDACTED_VALUE } from './company-portability/redaction.js';

const COMPANY_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

function nextSharingSettings(
  settings: CompanySettings,
  exportedAt: string,
  mode: CompanyPackageMode,
): CompanySettings {
  const next = { ...settings };
  next.sharing = {
    ...(next.sharing ?? {
      mode: 'local' as const,
      readiness: 'ready' as const,
    }),
    lastExportedAt: exportedAt,
    lastExportMode: mode,
  };
  return next;
}

function assertCompanySlug(slug: string): void {
  if (!COMPANY_SLUG_RE.test(slug)) {
    throw new Error(`[portability] slug "${slug}" must match /^[a-z0-9][a-z0-9-]{0,62}$/`);
  }
}

export function createCompanyPortabilityService(deps: CompanyPortabilityServiceDeps) {
  const now = deps.now ?? (() => new Date());

  return {
    async exportCompany({
      companyId,
      mode,
    }: ExportCompanyPackageInput): Promise<ExportCompanyPackageResult> {
      const company = deps.companiesRepo.getById(companyId);
      if (!company) {
        throw new Error(`[portability] company not found: ${companyId}`);
      }

      const { operatorId } = deps.operatorAccessService.ensureLocalOwnerForCompany(companyId);
      const exportedAt = now();
      const packageData = buildCompanyPackage(
        company,
        mode,
        { at: exportedAt.toISOString(), byOperatorId: operatorId },
        deps,
      );
      const validation = validateCompanyPackage(packageData);
      if (!validation.ok) {
        throw new Error(`[portability] assembled package is invalid: ${validation.error}`);
      }

      const destinationDir = exportDestinationDir(deps.exportRootDir, mode);
      await mkdir(destinationDir, { recursive: true });
      const packagePath = await uniquePackagePath(
        destinationDir,
        exportFileName(company.slug, mode, exportedAt),
      );
      await writeFile(packagePath, JSON.stringify(packageData, null, 2), 'utf8');

      deps.companiesRepo.update(companyId, {
        settings: nextSharingSettings(
          parseCompanySettings(company.settingsJson),
          exportedAt.toISOString(),
          mode,
        ) as unknown as Record<string, unknown>,
      });

      return { packagePath, manifest: packageData.manifest };
    },

    async listTemplates(): Promise<CompanyTemplateSummary[]> {
      return listTemplateSummariesFromDisk(deps.exportRootDir);
    },

    async installTemplate(input: {
      packagePath?: string;
      packageRef?: string;
    }): Promise<CompanyTemplateSummary> {
      const { packageData, source } = await readPackageFromSource(input, deps, 'installTemplate');
      assertTemplatePackage(packageData);

      const libraryDir = templateLibraryDir(deps.exportRootDir);
      await mkdir(libraryDir, { recursive: true });

      const destinationPath = await uniquePackagePath(
        libraryDir,
        exportFileName(packageData.company.slug, 'template', now()),
      );

      if (source.kind === 'local-path') {
        const sourcePath = resolve(source.packagePath ?? source.resolvedRef);
        if (sourcePath !== resolve(destinationPath)) {
          await copyFile(sourcePath, destinationPath);
        }
      } else {
        await writeFile(destinationPath, JSON.stringify(packageData, null, 2), 'utf8');
      }

      return buildTemplateSummary(destinationPath, packageData);
    },

    async previewImport(input: {
      packagePath?: string;
      packageRef?: string;
    }): Promise<CompanyImportPreview> {
      const { packageData, source } = await readPackageFromSource(input, deps, 'previewImport');
      assertImportablePackage(packageData);
      return buildImportPreview(packageData, deps, source);
    },

    async importAsNewCompany(
      input: ImportCompanyPackageInput,
    ): Promise<ImportCompanyPackageResult> {
      const { packageData, source } = await readPackageFromSource(
        input,
        deps,
        'importAsNewCompany',
      );
      assertImportablePackage(packageData);
      const preview = buildImportPreview(packageData, deps, source);
      const name = input.name?.trim() || preview.suggestedCompanyName;
      const slug = input.slug?.trim() || preview.suggestedSlug;
      assertCompanySlug(slug);
      if (deps.companiesRepo.getBySlug(slug)) {
        throw new Error(`[portability] slug "${slug}" is already in use`);
      }

      const companyId = deps.runInTransaction(() =>
        importPackage(packageData, { name, slug }, deps),
      );
      deps.routineService.start?.(companyId);

      return { companyId, manifest: packageData.manifest };
    },
  };
}

export type CompanyPortabilityService = ReturnType<typeof createCompanyPortabilityService>;
