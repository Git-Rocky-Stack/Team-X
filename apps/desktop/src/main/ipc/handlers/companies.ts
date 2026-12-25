/**
 * IPC handlers: the workspace lifecycle (list, create, update, archive,
 * restore, delete), package export and import, and templates.
 */

import {
  COMPANY_PACKAGE_MODES,
  type CompaniesUpdateRequest,
  type CompanyPackageSecretBinding,
  type CompanyUpdatedPayload,
} from '@team-x/shared-types';

import type { CompanyRow, UpdateCompanyInput } from '../../db/repos/companies.js';

import type { HandlerContext } from './context.js';
import type { IpcHandlers } from './contract.js';
import {
  applySecretBindings,
  assertCompanyActive,
  assertPackageRef,
  assertSecretBindings,
  rowToCompany,
} from './mappers.js';

export type CompaniesHandlers = Pick<
  IpcHandlers,
  | 'companiesList'
  | 'companiesCreate'
  | 'companiesArchive'
  | 'companiesRestore'
  | 'companiesUpdate'
  | 'companiesDelete'
  | 'companiesExportPackage'
  | 'companiesPreviewImportPackage'
  | 'companiesImportPackage'
  | 'companiesListTemplates'
  | 'companiesInstallTemplate'
>;

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MAX_NAME_LENGTH = 120;

function assertSlug(value: unknown, channel: string): string {
  if (typeof value === 'string' && SLUG_PATTERN.test(value)) return value;
  throw new Error(
    `[ipc] ${channel}: slug "${String(value ?? '')}" must match ${SLUG_PATTERN} (1 to 63 lowercase letters, digits and hyphens, not starting with a hyphen)`,
  );
}

function assertCompanyId(req: { companyId?: unknown } | null | undefined, channel: string): string {
  if (!req || typeof req !== 'object') {
    throw new Error(`[ipc] ${channel}: request body is required`);
  }
  if (typeof req.companyId !== 'string' || req.companyId.length === 0) {
    throw new Error(`[ipc] ${channel}: companyId is required`);
  }
  return req.companyId;
}

/** SQLite's own text for a taken slug means nothing to the person who typed it. */
function slugTakenError(err: unknown, slug: string | undefined, channel: string): unknown {
  const message = err instanceof Error ? err.message : String(err);
  const isTaken = message.includes('UNIQUE') && message.includes('slug');
  return isTaken ? new Error(`[ipc] ${channel}: slug "${String(slug)}" is already in use`) : err;
}

/** The fields a request sets, checked. Settings hold only the keys that change. */
function validateCompanyPatch(req: CompaniesUpdateRequest): UpdateCompanyInput {
  const channel = 'companies.update';
  const patch: UpdateCompanyInput = {};
  if (req.name !== undefined) {
    if (typeof req.name !== 'string') {
      throw new Error(`[ipc] ${channel}: name must be a string when provided`);
    }
    patch.name = req.name.trim();
    if (patch.name.length === 0) {
      throw new Error(`[ipc] ${channel}: name must be non-empty after trim when provided`);
    }
    if (patch.name.length > MAX_NAME_LENGTH) {
      throw new Error(`[ipc] ${channel}: name exceeds ${MAX_NAME_LENGTH} chars`);
    }
  }
  if (req.slug !== undefined) patch.slug = assertSlug(req.slug, channel);
  if (req.settings !== undefined) {
    if (req.settings === null || typeof req.settings !== 'object' || Array.isArray(req.settings)) {
      throw new Error(`[ipc] ${channel}: settings must be a plain object when provided`);
    }
    patch.settings = req.settings;
  }
  if (req.icon !== undefined) {
    if (req.icon !== null && typeof req.icon !== 'string') {
      throw new Error(`[ipc] ${channel}: icon must be a string or null when provided`);
    }
    patch.icon = req.icon;
  }
  if (req.theme !== undefined) {
    if (typeof req.theme !== 'string') {
      throw new Error(`[ipc] ${channel}: theme must be a string when provided`);
    }
    patch.theme = req.theme;
  }
  return patch;
}

/**
 * The stored settings with `changes` applied; a key set to null or undefined goes.
 * Screens send what they last read, so replacing the whole object would undo
 * whatever another part of the app wrote since.
 */
function mergeSettings(
  company: CompanyRow,
  changes: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...rowToCompany(company).settings, ...changes };
  return Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== null && value !== undefined),
  );
}

export function createCompaniesHandlers(ctx: HandlerContext): CompaniesHandlers {
  const {
    companiesRepo,
    companyPortabilityService,
    secretsStore,
    vaultService,
    operatorAccessService,
    orchestrator,
    routineService,
    copilotAnalyzerService,
    copilotEventWindow,
    agentWakeupRequestsRepo,
    ensureSystemForCompany,
    emitUserAuditEvent,
  } = ctx;

  /** One background service that fails to start does not undo the change to the workspace. */
  function startService(name: string, companyId: string, start: () => void): void {
    try {
      start();
    } catch (err) {
      console.error(`[ipc] companies: ${name} did not start for company ${companyId}:`, err);
    }
  }

  function startBackgroundWork(companyId: string): void {
    startService('routine scheduler', companyId, () => routineService?.start(companyId));
    startService('copilot analyzer', companyId, () => copilotAnalyzerService?.start(companyId));
  }

  /** The analyzer first: a tick still running would fill the event window again. */
  function stopBackgroundWork(companyId: string): void {
    copilotAnalyzerService?.stop(companyId);
    copilotEventWindow?.clear(companyId);
    routineService?.stop(companyId);
  }

  /** Called once the import is done: a package that cannot be read must not replace a working key. */
  async function saveImportedKeys(
    bindings: CompanyPackageSecretBinding[],
    done: string,
  ): Promise<void> {
    try {
      await applySecretBindings(secretsStore, bindings);
    } catch (err) {
      console.error('[ipc] companies: could not store an imported provider key:', err);
      throw new Error(
        `[ipc] ${done}, but its provider key could not be saved. Enter the key again in the provider settings.`,
      );
    }
  }

  /** Files live in a folder named after the slug, so the two change together or not at all. */
  async function updateWithFolder(company: CompanyRow, patch: UpdateCompanyInput): Promise<void> {
    const nextSlug = patch.slug;
    if (nextSlug === undefined || nextSlug === company.slug) {
      companiesRepo.update(company.id, patch);
      return;
    }
    if (companiesRepo.list().some((other) => other.slug === nextSlug)) {
      throw new Error(`[ipc] companies.update: slug "${nextSlug}" is already in use`);
    }
    await vaultService.moveWorkspaceFolder(company.slug, nextSlug);
    try {
      companiesRepo.update(company.id, patch);
    } catch (err) {
      await vaultService.moveWorkspaceFolder(nextSlug, company.slug);
      throw err;
    }
  }

  return {
    async companiesList() {
      return companiesRepo.list().map(rowToCompany);
    },

    async companiesCreate(req) {
      if (!req || typeof req !== 'object') {
        throw new Error('[ipc] companies.create: request body is required');
      }
      const name = typeof req.name === 'string' ? req.name.trim() : '';
      if (name.length === 0) {
        throw new Error('[ipc] companies.create: name is required (non-empty after trim)');
      }
      if (name.length > MAX_NAME_LENGTH) {
        throw new Error(`[ipc] companies.create: name exceeds ${MAX_NAME_LENGTH} chars`);
      }
      const slug = assertSlug(req.slug, 'companies.create');
      if (
        req.settings !== undefined &&
        (req.settings === null || typeof req.settings !== 'object')
      ) {
        throw new Error('[ipc] companies.create: settings must be a plain object when provided');
      }
      if (req.icon !== undefined && typeof req.icon !== 'string') {
        throw new Error('[ipc] companies.create: icon must be a string when provided');
      }
      if (req.theme !== undefined && typeof req.theme !== 'string') {
        throw new Error('[ipc] companies.create: theme must be a string when provided');
      }
      // Without its two system employees a workspace can run neither the agent nor the analyzer.
      if (!ensureSystemForCompany) {
        throw new Error(
          '[ipc] companies.create: ensureSystemForCompany dep unwired — refusing to create a company without the system-agent + system-copilot bootstrap path. Check the composition root in main/index.ts.',
        );
      }

      let companyId: string;
      try {
        companyId = companiesRepo.create({
          name,
          slug,
          settings: req.settings,
          icon: req.icon,
          theme: req.theme,
        });
      } catch (err) {
        throw slugTakenError(err, slug, 'companies.create');
      }

      const system = ensureSystemForCompany(companyId);
      startService('local owner', companyId, () =>
        operatorAccessService?.ensureLocalOwnerForCompany(companyId),
      );
      startBackgroundWork(companyId);
      emitUserAuditEvent('company.created', companyId, {
        companyId,
        slug,
        name,
        systemAgentEmployeeId: system.agentEmployeeId,
        systemCopilotEmployeeId: system.copilotEmployeeId,
        createdAt: Date.now(),
      });

      return {
        companyId,
        systemAgentEmployeeId: system.agentEmployeeId,
        systemCopilotEmployeeId: system.copilotEmployeeId,
      };
    },

    async companiesArchive(req) {
      const companyId = assertCompanyId(req, 'companies.archive');
      stopBackgroundWork(companyId);
      companiesRepo.archive(companyId);
      orchestrator.dropQueuedTurns(companyId);
      emitUserAuditEvent('company.archived', companyId, { companyId, archivedAt: Date.now() });
    },

    async companiesRestore(req) {
      const companyId = assertCompanyId(req, 'companies.restore');
      const company = companiesRepo.getById(companyId);
      if (!company) throw new Error(`[ipc] companies.restore: company not found: ${companyId}`);
      if (company.status !== 'archived') return;

      // While it is still archived, so that nothing it missed can start.
      agentWakeupRequestsRepo?.cancelDue(companyId);
      startService('routines', companyId, () => routineService?.skipMissed(companyId));
      // The row first: the scheduler starts only for a live workspace.
      companiesRepo.restore(companyId);
      // Start-up skips archived workspaces, so this one may have missed a newer system employee.
      startService('system employees', companyId, () => ensureSystemForCompany?.(companyId));
      startBackgroundWork(companyId);
      emitUserAuditEvent('company.restored', companyId, { companyId, restoredAt: Date.now() });
    },

    async companiesUpdate(req) {
      const companyId = assertCompanyId(req, 'companies.update');
      assertCompanyActive(companiesRepo, companyId, 'companies.update');
      const changes = validateCompanyPatch(req);
      const company = companiesRepo.getById(companyId);
      if (!company) throw new Error(`[ipc] companies.update: company not found: ${companyId}`);

      const patch = changes.settings
        ? { ...changes, settings: mergeSettings(company, changes.settings) }
        : changes;
      try {
        await updateWithFolder(company, patch);
      } catch (err) {
        throw slugTakenError(err, patch.slug, 'companies.update');
      }

      // An empty patch still emits, so a screen that updated optimistically reads the row again.
      emitUserAuditEvent<CompanyUpdatedPayload>('company.updated', companyId, {
        companyId,
        patchedKeys: Object.keys(changes) as CompanyUpdatedPayload['patchedKeys'],
        updatedAt: Date.now(),
      });
    },

    async companiesDelete(req) {
      const companyId = assertCompanyId(req, 'companies.delete');
      // An archived workspace can be deleted too: that is how its data goes for good.
      const company = companiesRepo.getById(companyId);
      if (!company) throw new Error(`[ipc] companies.delete: company not found: ${companyId}`);

      stopBackgroundWork(companyId);
      companiesRepo.delete(companyId);
      try {
        await vaultService.removeWorkspaceFolder(company.slug);
      } catch (err) {
        console.error(`[ipc] companies.delete: folder "${company.slug}" was not removed:`, err);
      }
      emitUserAuditEvent('company.deleted', companyId, {
        companyId,
        slug: company.slug,
        name: company.name,
        deletedAt: Date.now(),
      });
    },

    async companiesExportPackage(req) {
      if (typeof req.companyId !== 'string' || req.companyId.length === 0) {
        throw new Error('[ipc] companies.exportPackage: companyId is required');
      }
      if (!COMPANY_PACKAGE_MODES.includes(req.mode)) {
        throw new Error(`[ipc] companies.exportPackage: invalid mode "${String(req.mode)}"`);
      }
      if (!companyPortabilityService) {
        throw new Error('[ipc] companies.exportPackage: companyPortabilityService dep is required');
      }
      assertCompanyActive(companiesRepo, req.companyId, 'companies.exportPackage');
      const result = await companyPortabilityService.exportCompany(req);
      emitUserAuditEvent('company.packageExported', req.companyId, {
        mode: req.mode,
        packageId: result.manifest.packageId,
        packagePath: result.packagePath,
        exportedAt: result.manifest.exportedAt,
        sharingMode: result.manifest.sharingMode,
        sectionCount: result.manifest.sections.length,
      });
      return result;
    },

    async companiesPreviewImportPackage(req) {
      const packageRef = assertPackageRef(req, 'companies.previewImportPackage');
      if (!companyPortabilityService) {
        throw new Error(
          '[ipc] companies.previewImportPackage: companyPortabilityService dep is required',
        );
      }
      return companyPortabilityService.previewImport(packageRef);
    },

    async companiesImportPackage(req) {
      const packageRef = assertPackageRef(req, 'companies.importPackage');
      if (req.name !== undefined && typeof req.name !== 'string') {
        throw new Error('[ipc] companies.importPackage: name must be a string when provided');
      }
      if (req.slug !== undefined && typeof req.slug !== 'string') {
        throw new Error('[ipc] companies.importPackage: slug must be a string when provided');
      }
      const secretBindings = assertSecretBindings(req.secretBindings, 'companies.importPackage');
      if (!companyPortabilityService) {
        throw new Error('[ipc] companies.importPackage: companyPortabilityService dep is required');
      }
      const result = await companyPortabilityService.importAsNewCompany({
        ...packageRef,
        name: req.name,
        slug: req.slug,
        secretBindings,
      });
      emitUserAuditEvent('company.packageImported', result.companyId, {
        packageId: result.manifest.packageId,
        mode: result.manifest.mode,
        packageRef: packageRef.packageRef ?? packageRef.packagePath,
        sharingMode: result.manifest.sharingMode,
        secretBindingCount: secretBindings.length,
        importedAt: Date.now(),
      });
      await saveImportedKeys(secretBindings, 'companies.importPackage: the workspace was imported');
      return result;
    },

    async companiesListTemplates(req) {
      if (!companyPortabilityService) {
        throw new Error('[ipc] companies.listTemplates: companyPortabilityService dep is required');
      }
      if (req?.companyId !== undefined) {
        if (typeof req.companyId !== 'string' || req.companyId.trim().length === 0) {
          throw new Error(
            '[ipc] companies.listTemplates: companyId must be a non-empty string when provided',
          );
        }
        assertCompanyActive(companiesRepo, req.companyId.trim(), 'companies.listTemplates');
      }
      return {
        templates: await companyPortabilityService.listTemplates(),
      };
    },

    async companiesInstallTemplate(req) {
      const packageRef = assertPackageRef(req, 'companies.installTemplate');
      if (req.companyId !== undefined) {
        if (typeof req.companyId !== 'string' || req.companyId.trim().length === 0) {
          throw new Error(
            '[ipc] companies.installTemplate: companyId must be a non-empty string when provided',
          );
        }
        assertCompanyActive(companiesRepo, req.companyId.trim(), 'companies.installTemplate');
      }
      const secretBindings = assertSecretBindings(req.secretBindings, 'companies.installTemplate');
      if (!companyPortabilityService) {
        throw new Error(
          '[ipc] companies.installTemplate: companyPortabilityService dep is required',
        );
      }
      const result = await companyPortabilityService.installTemplate(packageRef);
      if (req.companyId) {
        emitUserAuditEvent('company.templateInstalled', req.companyId.trim(), {
          packageId: result.manifest.packageId,
          packagePath: result.packagePath,
          packageRef: packageRef.packageRef ?? packageRef.packagePath,
          templateName: result.company.name,
          sharingMode: result.manifest.sharingMode,
          secretBindingCount: secretBindings.length,
        });
      }
      await saveImportedKeys(
        secretBindings,
        'companies.installTemplate: the template was installed',
      );
      return {
        template: result,
      };
    },
  };
}
