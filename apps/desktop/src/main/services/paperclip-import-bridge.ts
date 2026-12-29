import { resolve } from 'node:path';

import {
  type CompanyImportPreview,
  type CompanyPackage,
  type CompanyPackageMissingSecretRef,
  type CompanyPackageSection,
  type Employee,
  type ExtensionSummary,
  type PaperclipImportBridgePreview,
  type PaperclipUnsupportedAdapter,
  type RuntimeProfileSummary,
  type SkillAssignment,
  type Ticket,
  validateCompanyPackage,
} from '@team-x/shared-types';

import { HUMAN_USER_ID } from '../db/human-user.js';

import { type PaperclipExportBundle, isRecord } from './paperclip-export-folder.js';
import {
  type AdapterRecord,
  adapterKind,
  normalizeAdapters,
  normalizeAgents,
  normalizeSkills,
  normalizeWork,
  readString,
  sanitizeAdapterValue,
  slugify,
  uniqueId,
} from './paperclip-records.js';
import { collectRuntimeSecretRefs } from './runtime-secret-refs.js';

// The renderer shows what an import would produce, so the preview shape is
// shared. The raw export above is not: only this file reads that untyped data.
export type {
  PaperclipImportBridgePreview,
  PaperclipUnsupportedAdapter,
} from '@team-x/shared-types';

export interface PaperclipImportBridgeOptions {
  sourceAppVersion?: string;
  exportedByOperatorId?: string | null;
  now?: () => Date;
}

const TEAMX_PACKAGE_VERSION = 1;
const DEFAULT_SOURCE_APP_VERSION = 'paperclip-import-bridge';

function buildRuntimeProfiles(input: {
  adapters: AdapterRecord[];
  agentIdMap: Map<string, string>;
  companyId: string;
  now: number;
}): {
  runtimeProfiles: RuntimeProfileSummary[];
  unsupportedAdapters: PaperclipUnsupportedAdapter[];
  compatibility: string[];
} {
  const usedSlugs = new Set<string>();
  const unsupportedAdapters: PaperclipUnsupportedAdapter[] = [];
  const compatibility = new Set<string>();
  const runtimeProfiles: RuntimeProfileSummary[] = [];

  for (const adapter of input.adapters) {
    const kind = adapterKind(adapter.type);
    if (!kind) {
      unsupportedAdapters.push({
        id: adapter.id,
        name: adapter.name,
        type: adapter.type,
        reason: 'No Team-X runtime profile kind maps to this Paperclip adapter type.',
      });
      compatibility.add('paperclip-unsupported-adapters-require-manual-recreation');
      continue;
    }

    const slug = uniqueId('pc-runtime', adapter.id || adapter.name, usedSlugs);
    const boundEmployeeIds = adapter.boundAgentIds
      .map((agentId) => input.agentIdMap.get(agentId))
      .filter((agentId): agentId is string => Boolean(agentId));
    const config = sanitizeAdapterValue(
      {
        ...adapter.config,
        source: {
          kind: 'paperclip-adapter',
          adapterId: adapter.id,
          adapterType: adapter.type,
        },
      },
      adapter.providerId,
    ) as Record<string, unknown>;

    if (collectRuntimeSecretRefs(config).length > 0) {
      compatibility.add('runtime-secret-refs-require-rebinding');
    }

    runtimeProfiles.push({
      id: slug,
      companyId: input.companyId,
      name: adapter.name,
      slug,
      kind,
      enabled: false,
      config,
      lastHealthStatus: 'unknown',
      lastHealthMessage: 'Imported from Paperclip export; validate before live runtime use.',
      lastValidatedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
      executionMode: kind === 'http' || kind === 'teamx-internal' ? 'native' : 'planned',
      boundEmployeeIds,
      boundEmployeeCount: boundEmployeeIds.length,
    });
  }

  return {
    runtimeProfiles,
    unsupportedAdapters,
    compatibility: Array.from(compatibility).sort(),
  };
}

function collectPackageSecretRefs(packageData: CompanyPackage): CompanyPackageMissingSecretRef[] {
  return (packageData.autonomy?.runtimeProfiles ?? []).flatMap((profile) =>
    collectRuntimeSecretRefs(profile.config, `runtimeProfiles.${profile.id}.config`).map(
      ({ path, ref }) => ({
        id: `${path}:${ref.providerId}:${ref.key}`,
        path,
        label: `${profile.name}: ${ref.providerId} ${ref.key}`,
        source: 'runtime-secret-ref' as const,
        providerId: ref.providerId,
        key: ref.key,
        bindable: ref.key === 'apiKey',
      }),
    ),
  );
}

function packageSections(packageData: CompanyPackage): CompanyPackageSection[] {
  const sections = new Set<CompanyPackageSection>(['company']);
  if ((packageData.employees?.length ?? 0) > 0) sections.add('employees');
  if ((packageData.orgEdges?.length ?? 0) > 0) sections.add('org');
  if (
    (packageData.autonomy?.runtimeProfiles?.length ?? 0) > 0 ||
    (packageData.autonomy?.budgetPolicies?.length ?? 0) > 0 ||
    (packageData.autonomy?.routines?.length ?? 0) > 0
  ) {
    sections.add('autonomy');
  }
  if (
    (packageData.extensions?.extensions?.length ?? 0) > 0 ||
    (packageData.extensions?.skillAssignments?.length ?? 0) > 0
  ) {
    sections.add('extensions');
  }
  if ((packageData.tickets?.length ?? 0) > 0) sections.add('tickets');
  return Array.from(sections);
}

function buildImportPlan(
  preview: CompanyImportPreview,
  source: NonNullable<CompanyImportPreview['source']>,
) {
  const items = [
    {
      id: 'company',
      section: 'company' as const,
      action: 'create' as const,
      label: 'Create Team-X workspace from Paperclip export',
      detail: `Workspace "${preview.suggestedCompanyName}" will be created with slug "${preview.suggestedSlug}".`,
      count: 1,
    },
    {
      id: 'employees',
      section: 'employees' as const,
      action: preview.manifest.sections.includes('employees')
        ? ('create' as const)
        : ('skip' as const),
      label: 'Map Paperclip agents to Team-X employees',
      detail:
        'Each Paperclip agent is recreated as a Team-X employee with local ids. A provider that is not in Settings, Providers here is left out.',
    },
    {
      id: 'runtime-profiles',
      section: 'autonomy' as const,
      action: (preview.runtimeProfileCount ?? 0) > 0 ? ('create' as const) : ('skip' as const),
      label: 'Map Paperclip adapters to runtime profiles',
      detail: 'Supported adapters become Team-X runtime profiles and must be validated locally.',
      count: preview.runtimeProfileCount ?? 0,
    },
    {
      id: 'secret-bindings',
      section: 'secret-bindings' as const,
      action:
        (preview.missingSecretRefs?.length ?? 0) > 0 ? ('replace' as const) : ('skip' as const),
      label: 'Rebind Paperclip runtime secrets',
      detail:
        'Inline Paperclip secrets are converted to Team-X runtime secret refs and are not written into the package.',
      count: preview.missingSecretRefs?.length ?? 0,
    },
  ];
  const totals = { create: 0, rename: 0, skip: 0, replace: 0 };
  for (const item of items) {
    totals[item.action] += 1;
  }
  return {
    source,
    items,
    totals,
    canImport: true,
    canInstallTemplate: false,
  };
}

function buildSource(bundle: PaperclipExportBundle) {
  const input = bundle.sourcePath ?? 'paperclip-export';
  const resolvedRef = bundle.sourcePath ? resolve(bundle.sourcePath) : 'paperclip-export';
  return {
    kind: 'local-path' as const,
    input,
    resolvedRef,
    packagePath: bundle.sourcePath ? resolve(bundle.sourcePath) : undefined,
  };
}

export function previewPaperclipImportBridge(
  bundle: PaperclipExportBundle,
  options: PaperclipImportBridgeOptions = {},
): PaperclipImportBridgePreview {
  const nowDate = options.now?.() ?? new Date();
  const now = nowDate.getTime();
  const companyRecord = isRecord(bundle.company) ? bundle.company : {};
  const companyName = readString(
    companyRecord,
    ['name', 'companyName', 'workspaceName'],
    'Paperclip Import',
  );
  const companySlug = slugify(
    readString(companyRecord, ['slug', 'id'], companyName),
    'paperclip-import',
  );
  const companyId = `paperclip-${companySlug}`;
  const usedAgentIds = new Set<string>();
  const { agents, idMap: agentIdMap } = normalizeAgents(bundle.agents ?? [], usedAgentIds);
  const adapters = normalizeAdapters(bundle.adapters ?? []);
  const work = [
    ...normalizeWork(bundle.tasks ?? [], 'task', now),
    ...normalizeWork(bundle.issues ?? [], 'issue', now),
  ];
  const skills = normalizeSkills(bundle.skills ?? []);
  const runtime = buildRuntimeProfiles({
    adapters,
    agentIdMap,
    companyId,
    now,
  });

  const employees: Employee[] = agents.map((agent) => ({
    id: agent.id,
    companyId,
    rolePackId: 'strategia-official',
    roleId: agent.roleId,
    roleMdSha: 'paperclip-import',
    level: agent.level,
    name: agent.name,
    title: agent.title,
    status: 'idle',
    providerPref: agent.providerPref,
    modelPref: agent.modelPref,
    createdAt: now,
  }));

  const agentIds = new Set(agents.map((agent) => agent.id));
  const orgEdges = agents
    .map((agent) => {
      const managerId = agent.managerId ? agentIdMap.get(agent.managerId) : null;
      return managerId && agentIds.has(managerId) ? { managerId, reportId: agent.id } : null;
    })
    .filter((edge): edge is { managerId: string; reportId: string } => edge !== null);

  const ticketIds = new Map(
    work.map(({ id, kind }) => [id, `pc-${kind}-${slugify(id, 'work')}`] as const),
  );
  const tickets: Ticket[] = work.map((item) => {
    const assigneeId = item.assigneeId ? (agentIdMap.get(item.assigneeId) ?? null) : null;
    return {
      id: `pc-${item.kind}-${slugify(item.id, 'work')}`,
      companyId,
      title: item.title,
      description: item.description,
      status: item.status,
      priority: item.priority,
      assigneeId,
      reporterId: assigneeId ?? HUMAN_USER_ID,
      reporterKind: assigneeId ? 'employee' : 'user',
      labelsJson: JSON.stringify(item.labels),
      dependenciesJson: JSON.stringify(item.dependencies.flatMap((id) => ticketIds.get(id) ?? [])),
      slaHours: null,
      dueAt: null,
      threadId: null,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      closedAt: item.status === 'done' ? item.updatedAt : null,
    };
  });

  const extensions: ExtensionSummary[] = skills.map((skill) => ({
    id: `pc-skill-${slugify(skill.id, 'skill')}`,
    kind: 'skill',
    companyId,
    name: skill.name,
    slug: slugify(skill.id || skill.name, 'skill'),
    sourceKind: 'template',
    sourceRef: skill.sourceRef,
    version: null,
    updateChannel: null,
    manifest: { source: 'paperclip', originalSkillId: skill.id },
    requestedCapabilities: [],
    requestedPaths: [],
    enabled: true,
    trustState: 'pending-review',
    runtimeRefId: null,
    installedAt: now,
    updatedAt: now,
  }));
  const extensionBySkillId = new Map(skills.map((skill, index) => [skill.id, extensions[index]]));
  const skillAssignments: SkillAssignment[] = [];
  for (const skill of skills) {
    const extension = extensionBySkillId.get(skill.id);
    if (!extension) continue;
    const employeeIds =
      skill.assignedAgentIds.length > 0
        ? skill.assignedAgentIds.flatMap((id) => agentIdMap.get(id) ?? [])
        : agents.filter((agent) => agent.skillIds.includes(skill.id)).map((agent) => agent.id);
    for (const employeeId of employeeIds) {
      skillAssignments.push({
        id: `pc-skill-assignment-${slugify(`${skill.id}-${employeeId}`, 'assignment')}`,
        extensionId: extension.id,
        companyId,
        employeeId,
        enabled: true,
        source: 'employee-override',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const warnings = [
    'Paperclip imports are staged as Team-X workspace packages; review the dry-run plan before mutating local state.',
    'Imported runtime profiles keep health unknown until validated on this host.',
  ];
  if (runtime.unsupportedAdapters.length > 0) {
    warnings.push(
      `${runtime.unsupportedAdapters.length} Paperclip adapter(s) require manual recreation because Team-X has no direct runtime mapping.`,
    );
  }

  const packageData: CompanyPackage = {
    manifest: {
      packageId: `paperclip-${companySlug}-${now}`,
      packageVersion: TEAMX_PACKAGE_VERSION,
      mode: 'workspace-export',
      workspaceOriginId: readString(companyRecord, ['workspaceId', 'id'], companyId),
      companyOriginId: readString(companyRecord, ['companyId', 'id'], companyId),
      sourceAppVersion: options.sourceAppVersion ?? DEFAULT_SOURCE_APP_VERSION,
      exportedAt:
        typeof bundle.exportedAt === 'string'
          ? bundle.exportedAt
          : typeof bundle.exportedAt === 'number'
            ? new Date(bundle.exportedAt).toISOString()
            : nowDate.toISOString(),
      exportedByOperatorId: options.exportedByOperatorId ?? HUMAN_USER_ID,
      sharingMode: 'local',
      sections: [],
      redactions: [],
      compatibility: runtime.compatibility,
    },
    company: {
      name: companyName,
      slug: companySlug,
      icon: null,
      theme: readString(companyRecord, ['theme'], 'dark'),
      settings: {
        sharing: {
          mode: 'local',
          readiness: runtime.unsupportedAdapters.length > 0 ? 'warning' : 'ready',
          missingRequirements: runtime.unsupportedAdapters.map(
            (adapter) => `Recreate unsupported Paperclip adapter "${adapter.name}".`,
          ),
        },
      },
    },
    employees,
    orgEdges,
    autonomy:
      runtime.runtimeProfiles.length > 0
        ? {
            runtimeProfiles: runtime.runtimeProfiles,
          }
        : undefined,
    extensions:
      extensions.length > 0 || skillAssignments.length > 0
        ? {
            extensions,
            skillAssignments,
          }
        : undefined,
    tickets,
  };
  packageData.manifest.sections = packageSections(packageData);

  const validation = validateCompanyPackage(packageData);
  if (!validation.ok) {
    throw new Error(`[paperclip-import] generated Team-X package is invalid: ${validation.error}`);
  }

  const missingSecretRefs = collectPackageSecretRefs(packageData);
  const source = buildSource(bundle);
  const importPreview: CompanyImportPreview = {
    manifest: packageData.manifest,
    warnings,
    missingSecrets: missingSecretRefs.map((entry) => entry.path),
    missingSecretRefs,
    suggestedCompanyName: companyName,
    suggestedSlug: companySlug,
    runtimeProfileCount: runtime.runtimeProfiles.length,
    runtimeProfileKinds: Array.from(
      new Set(runtime.runtimeProfiles.map((profile) => profile.kind)),
    ),
    runtimeTemplateNotes: [
      'Paperclip adapter configs were translated into Team-X runtime profile candidates.',
      'Validate each runtime profile and bind missing secrets before launch.',
    ],
    source,
    plan: undefined,
  };
  importPreview.plan = buildImportPlan(importPreview, source);

  return {
    packageData,
    importPreview,
    warnings,
    unsupportedAdapters: runtime.unsupportedAdapters,
    missingSecretRefs,
    counts: {
      agents: employees.length,
      runtimeProfiles: runtime.runtimeProfiles.length,
      tickets: tickets.length,
      skills: extensions.length,
      unsupportedAdapters: runtime.unsupportedAdapters.length,
      missingSecrets: missingSecretRefs.length,
    },
  };
}
