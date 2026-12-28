import { readFile, rm } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

import {
  type ExtensionsAutonomyMode,
  SAFE_LEVEL_GRANTS,
  type SkillAssignment,
} from '@team-x/shared-types';

import { parseRecord } from '../db/json-columns.js';
import type {
  AuthorityRepo,
  ExtensionRow,
  ExtensionsRepo,
  SkillAssignmentRow,
  SkillAssignmentsRepo,
} from '../db/repos/extensions.js';

import { createPublicFetch } from './public-fetch.js';
import {
  type LoadedSkillSource,
  type ParsedSkillManifest,
  type SkillFetch,
  loadLocalSkillSource,
  loadRemoteSkillSource,
} from './skill-sources.js';

const MAX_SKILL_FILE_BYTES = 2_000_000;

export interface SkillPromptBundleInput {
  companyId: string;
  employeeId: string;
}

export interface InstallLocalSkillInput {
  companyId: string;
  folderPath: string;
}

export interface InstallGithubSkillInput {
  companyId: string;
  sourceUrl: string;
}

export interface RemoveSkillInput {
  companyId: string;
  extensionId: string;
}

export interface UpsertSkillAssignmentInput {
  companyId: string;
  extensionId: string;
  employeeId?: string | null;
  enabled: boolean;
}

export interface SkillsServiceDeps {
  extensionsRepo: ExtensionsRepo;
  skillAssignmentsRepo: SkillAssignmentsRepo;
  authorityRepo: AuthorityRepo;
  settingsRepo: {
    getExtensions(): { autonomyMode: ExtensionsAutonomyMode };
  };
  skillsRoot: string;
  fetchFn?: SkillFetch;
  log?: {
    warn(message: string, err?: unknown): void;
  };
}

export interface SkillsService {
  installLocal(input: InstallLocalSkillInput): Promise<{ extensionId: string }>;
  installGithub(input: InstallGithubSkillInput): Promise<{ extensionId: string }>;
  removeSkill(input: RemoveSkillInput): Promise<ExtensionRow>;
  listAssignments(companyId: string): SkillAssignment[];
  upsertAssignment(input: UpsertSkillAssignmentInput): string;
  deleteAssignment(assignmentId: string): void;
  materializePromptBundle(input: SkillPromptBundleInput): Promise<string>;
}

/** What even the Safe level allows. Any other name waits, also one that Team-X does not know. */
const HARMLESS_CAPABILITIES = new Set(
  SAFE_LEVEL_GRANTS.filter(({ resourceKind }) => resourceKind === 'capability').map(
    ({ resourceId }) => resourceId,
  ),
);

function resolveAutonomyDecision(
  autonomyMode: ExtensionsAutonomyMode,
  manifest: ParsedSkillManifest,
): { enabled: boolean; trustState: 'trusted' | 'pending-review' } {
  const isHarmless =
    manifest.requestedPaths.length === 0 &&
    manifest.requestedCapabilities.every((capability) => HARMLESS_CAPABILITIES.has(capability));

  return autonomyMode === 'autonomous' || (autonomyMode === 'balanced' && isHarmless)
    ? { enabled: true, trustState: 'trusted' }
    : { enabled: false, trustState: 'pending-review' };
}

function rowToSkillAssignment(row: SkillAssignmentRow): SkillAssignment {
  return {
    id: row.id,
    extensionId: row.extensionId,
    companyId: row.companyId,
    employeeId: row.employeeId,
    enabled: row.enabled,
    source: row.source as SkillAssignment['source'],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function buildPromptAdditionForSkill(
  extension: ExtensionRow,
  skillsRoot: string,
): Promise<string> {
  const manifest = parseRecord(extension.manifestJson);
  if (!manifest) return '';
  const snapshotDir = typeof manifest.snapshotDir === 'string' ? manifest.snapshotDir : '';
  const promptFile = typeof manifest.promptFile === 'string' ? manifest.promptFile : '';
  const instructionFiles = Array.isArray(manifest.instructionFiles)
    ? manifest.instructionFiles.filter((value): value is string => typeof value === 'string')
    : [];
  const toolRecommendations = Array.isArray(manifest.toolRecommendations)
    ? manifest.toolRecommendations.filter((value): value is string => typeof value === 'string')
    : [];
  if (!snapshotDir || !promptFile) return '';

  const sections: string[] = [];
  for (const file of [promptFile, ...instructionFiles]) {
    const path = join(snapshotDir, file);
    // The manifest can come from a package someone sent, and what is read here goes to a model.
    if (!isPathInside(skillsRoot, snapshotDir) || !isPathInside(snapshotDir, path)) {
      throw new Error(`[skills] ${path} is outside the installed copy of the skill`);
    }
    const text = await readFile(path, 'utf8');
    if (text.trim().length > 0) {
      sections.push(text.trim());
    }
  }

  const lines = [`## Installed Skill: ${extension.name}`];
  const description = typeof manifest.description === 'string' ? manifest.description : '';
  if (description.trim().length > 0) {
    lines.push(description.trim());
  }
  if (sections.length > 0) {
    lines.push(sections.join('\n\n'));
  }
  if (toolRecommendations.length > 0) {
    lines.push(`Recommended tools: ${toolRecommendations.join(', ')}`);
  }
  return lines.join('\n\n').trim();
}

function parseSnapshotDir(manifestJson: string | null): string | null {
  const snapshotDir = parseRecord(manifestJson)?.snapshotDir;
  return typeof snapshotDir === 'string' && snapshotDir.trim().length > 0 ? snapshotDir : null;
}

function isPathInside(parent: string, child: string): boolean {
  const relativePath = relative(resolve(parent), resolve(child));
  return relativePath.length > 0 && !relativePath.startsWith('..') && !isAbsolute(relativePath);
}

export function createSkillsService(deps: SkillsServiceDeps): SkillsService {
  const fetchFn =
    deps.fetchFn ?? createPublicFetch({ maxBytes: MAX_SKILL_FILE_BYTES, httpsOnly: true });
  const logger = deps.log ?? {
    warn: (message: string, err?: unknown) => console.warn(message, err),
  };

  function skillOf(companyId: string, extensionId: string): ExtensionRow {
    const extension = deps.extensionsRepo.getById(extensionId);
    if (!extension) throw new Error(`[skills] skill not found: ${extensionId}`);
    if (extension.kind !== 'skill') {
      throw new Error(`[skills] extension is not a skill: ${extensionId}`);
    }
    if (extension.companyId !== companyId) {
      throw new Error(`[skills] skill ${extensionId} does not belong to company ${companyId}`);
    }
    return extension;
  }

  async function installFromSource(
    companyId: string,
    sourceKind: 'local' | 'github' | 'url',
    sourceRef: string,
    source: LoadedSkillSource,
  ): Promise<{ extensionId: string }> {
    const autonomyMode = deps.settingsRepo.getExtensions().autonomyMode;
    const decision = resolveAutonomyDecision(autonomyMode, source.manifest);
    const manifestJson = JSON.stringify({
      schemaVersion: 1,
      description: source.manifest.description,
      promptFile: source.manifest.promptFile,
      instructionFiles: source.manifest.instructionFiles,
      toolRecommendations: source.manifest.toolRecommendations,
      requestedCapabilities: source.manifest.requestedCapabilities,
      requestedPaths: source.manifest.requestedPaths,
      healthStatus: 'healthy',
      healthIssues: [],
      ...source.sourceMetadata,
    });

    const extensionId = deps.extensionsRepo.create({
      companyId,
      kind: 'skill',
      name: source.manifest.name,
      slug: `skill-${source.manifest.slug}`,
      sourceKind,
      sourceRef,
      version: source.manifest.version,
      manifestJson,
      requestedCapabilitiesJson: JSON.stringify(source.manifest.requestedCapabilities),
      requestedPathsJson: JSON.stringify(source.manifest.requestedPaths),
      enabled: decision.enabled,
      trustState: decision.trustState,
    });

    const snapshotDir = join(deps.skillsRoot, extensionId);

    try {
      await source.snapshotTo(snapshotDir);
      deps.extensionsRepo.update(extensionId, {
        manifestJson: JSON.stringify({
          ...(JSON.parse(manifestJson) as Record<string, unknown>),
          snapshotDir,
        }),
      });

      deps.skillAssignmentsRepo.upsert({
        extensionId,
        companyId,
        employeeId: null,
        enabled: decision.enabled,
        source: 'workspace-default',
      });

      if (decision.trustState === 'pending-review') {
        for (const capability of source.manifest.requestedCapabilities) {
          deps.authorityRepo.createRequest({
            extensionId,
            resourceKind: 'capability',
            resourceId: capability,
            requestedPermission: 'allow',
            reason: 'Requested by installed skill manifest',
          });
        }
        for (const path of source.manifest.requestedPaths) {
          deps.authorityRepo.createRequest({
            extensionId,
            resourceKind: 'path',
            resourceId: path,
            requestedPermission: 'allow',
            reason: 'Requested by installed skill manifest',
          });
        }
      }
      return { extensionId };
    } catch (err) {
      deps.extensionsRepo.delete(extensionId);
      await rm(snapshotDir, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    }
  }

  return {
    async installLocal({ companyId, folderPath }) {
      if (!companyId) throw new Error('[skills] companyId is required');
      const source = await loadLocalSkillSource(folderPath);
      return installFromSource(companyId, 'local', resolve(folderPath), source);
    },

    async installGithub({ companyId, sourceUrl }) {
      if (!companyId) throw new Error('[skills] companyId is required');
      const loaded = await loadRemoteSkillSource(sourceUrl, fetchFn);
      return installFromSource(companyId, loaded.sourceKind, sourceUrl, loaded.source);
    },

    async removeSkill({ companyId, extensionId }) {
      if (!companyId) throw new Error('[skills] companyId is required');
      if (!extensionId) throw new Error('[skills] extensionId is required');
      const extension = skillOf(companyId, extensionId);

      deps.authorityRepo.deleteGrantsByScope('extension', extensionId);
      deps.extensionsRepo.delete(extensionId);

      const snapshotDir = parseSnapshotDir(extension.manifestJson);
      if (snapshotDir && isPathInside(deps.skillsRoot, snapshotDir)) {
        await rm(snapshotDir, { recursive: true, force: true }).catch((err) => {
          logger.warn(`[skills] failed to remove skill snapshot ${snapshotDir}`, err);
        });
      }

      return extension;
    },

    listAssignments(companyId: string) {
      return deps.skillAssignmentsRepo.listByCompany(companyId).map(rowToSkillAssignment);
    },

    upsertAssignment({ companyId, extensionId, employeeId, enabled }) {
      const extension = skillOf(companyId, extensionId);
      if (enabled && !parseSnapshotDir(extension.manifestJson)) {
        throw new Error('[skills] Its files did not come with the import. Install it again.');
      }
      const assign = () =>
        deps.skillAssignmentsRepo.upsert({
          extensionId,
          companyId,
          employeeId: employeeId ?? null,
          enabled,
          source: employeeId ? 'employee-override' : 'workspace-default',
        });
      // Giving it to one employee is no review: that is the switch for the whole workspace.
      if (employeeId) return assign();

      // Two writes, in the order in which only one of them means "off".
      if (!enabled) deps.extensionsRepo.update(extensionId, { enabled: false });
      const assignmentId = assign();
      if (enabled)
        deps.extensionsRepo.update(extensionId, { enabled: true, trustState: 'trusted' });
      return assignmentId;
    },

    deleteAssignment(assignmentId: string) {
      deps.skillAssignmentsRepo.delete(assignmentId);
    },

    async materializePromptBundle({ companyId, employeeId }) {
      const skillExtensions = deps.extensionsRepo
        .listSkillsByCompany(companyId)
        .filter((extension) => extension.enabled && extension.trustState === 'trusted');
      if (skillExtensions.length === 0) return '';

      const assignments = deps.skillAssignmentsRepo.listByCompany(companyId);
      const workspaceAssignments = new Map(
        assignments
          .filter((assignment) => assignment.employeeId === null)
          .map((assignment) => [assignment.extensionId, assignment]),
      );
      const employeeAssignments = new Map(
        assignments
          .filter((assignment) => assignment.employeeId === employeeId)
          .map((assignment) => [assignment.extensionId, assignment]),
      );

      const activeSkills = skillExtensions.filter((extension) => {
        const employeeOverride = employeeAssignments.get(extension.id);
        if (employeeOverride) return employeeOverride.enabled;
        const workspaceDefault = workspaceAssignments.get(extension.id);
        return workspaceDefault?.enabled ?? false;
      });

      const chunks: string[] = [];
      for (const extension of activeSkills) {
        try {
          const chunk = await buildPromptAdditionForSkill(extension, deps.skillsRoot);
          if (chunk.length > 0) chunks.push(chunk);
        } catch (err) {
          logger.warn(`[skills] failed to materialize prompt bundle for ${extension.id}`, err);
        }
      }

      return chunks.join('\n\n');
    },
  };
}
