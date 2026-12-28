/**
 * Writes a checked package into a new workspace. The package comes from someone
 * else, so nothing in it may act before a person turns it on.
 */

import {
  type AuthorityGrant,
  type BudgetPolicy,
  type CompanyPackage,
  type ExtensionSummary,
  type RuntimeProfileSummary,
  SAFE_LEVEL_GRANTS,
  type Ticket,
} from '@team-x/shared-types';

import { FIRED_STATUS } from '../../db/repos/employees.js';

import type { CompanyPortabilityServiceDeps } from './dependencies.js';
import { PORTABILITY_REDACTED_VALUE } from './redaction.js';

/** Ids in the package, and what each became here. */
type IdMap = Map<string, string>;

interface ImportContext {
  companyId: string;
  packageData: CompanyPackage;
  deps: CompanyPortabilityServiceDeps;
  /** Everyone, also those who were fired: finished work still names them. */
  people: IdMap;
  /** Those who work here. Only they get anything to do. */
  staff: IdMap;
  goals: IdMap;
  projects: IdMap;
  tickets: IdMap;
  runtimeProfiles: IdMap;
  routines: IdMap;
  extensions: IdMap;
}

/** Null for something the package does not hold: an id from elsewhere must never be stored. */
function mapped(ids: IdMap, id: string | null | undefined): string | null {
  return (id && ids.get(id)) || null;
}

/**
 * A provider has another id on every computer, and one that is chosen and missing stops the work.
 * So a package keeps its choice only of what is set up here.
 */
const isHere = (
  providerId: string | null | undefined,
  { providerExists }: Pick<CompanyPortabilityServiceDeps, 'providerExists'>,
) => typeof providerId === 'string' && providerExists(providerId);

/** Synchronous, because one database transaction has to hold all of it. */
export function importPackage(
  packageData: CompanyPackage,
  target: { name: string; slug: string },
  deps: CompanyPortabilityServiceDeps,
): string {
  const { company, manifest } = packageData;
  const { defaultProviderId, ...settings } = company.settings;
  const companyId = deps.companiesRepo.create({
    ...target,
    settings: {
      ...settings,
      ...(isHere(defaultProviderId, deps) ? { defaultProviderId } : {}),
      proactiveEnabled: false,
    },
    icon: company.icon ?? undefined,
    theme: company.theme,
    workspaceOriginId: manifest.workspaceOriginId,
    companyOriginId: manifest.companyOriginId,
  });
  const context: ImportContext = {
    companyId,
    packageData,
    deps,
    people: new Map(),
    staff: new Map(),
    goals: new Map(),
    projects: new Map(),
    tickets: new Map(),
    runtimeProfiles: new Map(),
    routines: new Map(),
    extensions: new Map(),
  };

  importEmployees(context);
  importOrgChart(context);
  importGoals(context);
  importProjects(context);
  importTickets(context);
  importRuntimeProfiles(context);
  importRoutines(context);
  importBudgets(context);
  importExtensions(context);
  importSkillAssignments(context);
  importPermissions(context);

  deps.operatorAccessService.ensureLocalOwnerForCompany(companyId);
  deps.ensureSystemForCompany?.(companyId);
  return companyId;
}

function importEmployees({ companyId, packageData, deps, people, staff }: ImportContext): void {
  for (const employee of packageData.employees ?? []) {
    const role = deps.roleLookup.getSpec(employee.roleId)?.frontmatter;
    // The name of a model means nothing to another provider.
    const chosen = employee.providerPref || packageData.company.settings.defaultProviderId;
    const keepsModel = !chosen || isHere(chosen, deps);
    const id = deps.employeesRepo.create({
      companyId,
      rolePackId: employee.rolePackId ?? 'strategia-official',
      roleId: employee.roleId,
      roleMdSha: employee.roleMdSha,
      level: employee.level,
      name: employee.name,
      title: employee.title,
      status: employee.status,
      ...(keepsModel ? { modelPref: employee.modelPref, providerPref: employee.providerPref } : {}),
      avatar: employee.avatar,
      toolsAllowed: role?.tools_allowed ?? [],
      toolsDenied: role?.tools_denied ?? [],
    });
    people.set(employee.id, id);
    if (employee.status !== FIRED_STATUS) staff.set(employee.id, id);
  }
}

function importOrgChart({ companyId, packageData, deps, staff }: ImportContext): void {
  for (const edge of packageData.orgEdges ?? []) {
    const managerId = mapped(staff, edge.managerId);
    const reportId = mapped(staff, edge.reportId);
    if (managerId && reportId) deps.orgEdgesRepo.setManager({ companyId, managerId, reportId });
  }
}

function importGoals({ companyId, packageData, deps, goals }: ImportContext): void {
  for (const { id, title, description, status, targetDate, progressPct } of packageData.goals ??
    []) {
    const goalId = deps.goalsRepo.create({ companyId, title, description, status, targetDate });
    deps.goalsRepo.update(goalId, { progressPct });
    goals.set(id, goalId);
  }
}

function importProjects(context: ImportContext): void {
  const { companyId, packageData, deps, people, staff } = context;
  for (const project of packageData.projects ?? []) {
    const isFinished = project.status === 'completed' || project.status === 'archived';
    const projectId = deps.projectsRepo.create({
      companyId,
      goalId: mapped(context.goals, project.goalId),
      title: project.title,
      description: project.description,
      leadId: mapped(isFinished ? people : staff, project.leadId),
      priority: project.priority,
      status: project.status,
      targetDate: project.targetDate,
    });
    context.projects.set(project.id, projectId);
  }
}

function importTickets(context: ImportContext): void {
  const { companyId, packageData, deps, people, staff } = context;
  const packaged = packageData.tickets ?? [];
  for (const ticket of packaged) {
    const ticketId = deps.ticketsRepo.create({
      companyId,
      title: ticket.title,
      description: ticket.description,
      priority: ticket.priority,
      status: ticket.status,
      assigneeId: mapped(ticket.status === 'done' ? people : staff, ticket.assigneeId),
      ...reporterOf(ticket, people),
      labelsJson: ticket.labelsJson,
      slaHours: ticket.slaHours,
      dueAt: ticket.dueAt,
      closedAt: ticket.closedAt,
    });
    context.tickets.set(ticket.id, ticketId);
  }

  // A second pass, because a parent or a dependency can come later in the list.
  const parents = new Map(packaged.map((ticket) => [ticket.id, ticket.parentTicketId]));
  for (const ticket of packaged) {
    const ticketId = mapped(context.tickets, ticket.id);
    if (!ticketId) continue;
    deps.ticketsRepo.update(ticketId, {
      goalId: mapped(context.goals, ticket.goalId),
      parentTicketId: isOwnAncestor(ticket.id, parents)
        ? null
        : mapped(context.tickets, ticket.parentTicketId),
      dependenciesJson: remapDependencies(ticket.dependenciesJson, context.tickets),
    });
  }

  for (const link of packageData.projectTicketLinks ?? []) {
    const projectId = mapped(context.projects, link.projectId);
    const ticketId = mapped(context.tickets, link.ticketId);
    if (projectId && ticketId) deps.projectsRepo.linkTicket(projectId, ticketId);
  }
}

function reporterOf(
  { reporterKind, reporterId }: Ticket,
  people: IdMap,
): Pick<Ticket, 'reporterKind' | 'reporterId'> {
  if (reporterKind !== 'employee') return { reporterKind, reporterId };
  const person = mapped(people, reporterId);
  return person
    ? { reporterKind, reporterId: person }
    : { reporterKind: 'system', reporterId: 'system' };
}

function isOwnAncestor(id: string, parents: Map<string, string | null | undefined>): boolean {
  const seen = new Set<string>();
  let ancestor = parents.get(id);
  while (ancestor && !seen.has(ancestor)) {
    if (ancestor === id) return true;
    seen.add(ancestor);
    ancestor = parents.get(ancestor);
  }
  return false;
}

function remapDependencies(dependenciesJson: string, tickets: IdMap): string {
  let ids: unknown;
  try {
    ids = JSON.parse(dependenciesJson);
  } catch {
    return '[]';
  }
  const known = Array.isArray(ids) ? ids.map((id) => mapped(tickets, String(id))) : [];
  return JSON.stringify(known.filter((id) => id !== null));
}

/**
 * Employees stay assigned to it. Until a person turns it on, a built-in runtime leaves them their
 * own provider, and one outside Team-X leaves them without work.
 */
function importRuntimeProfiles(context: ImportContext): void {
  const { companyId, packageData, deps, staff } = context;
  for (const profile of packageData.autonomy?.runtimeProfiles ?? []) {
    const runtimeProfileId = deps.runtimeProfilesRepo.create({
      companyId,
      name: profile.name,
      slug: profile.slug,
      kind: profile.kind,
      enabled: false,
      configJson: JSON.stringify(withoutRemovedVariables(profile.config)),
    });
    context.runtimeProfiles.set(profile.id, runtimeProfileId);
    for (const boundId of profile.boundEmployeeIds) {
      const employeeId = mapped(staff, boundId);
      if (!employeeId) continue;
      deps.runtimeProfilesRepo.upsertBinding({ companyId, employeeId, runtimeProfileId });
    }
  }
}

/** The stand-in for a removed value is not a value: a command would take it for one. */
function withoutRemovedVariables(config: RuntimeProfileSummary['config']): Record<string, unknown> {
  const { env, ...rest } = config ?? {};
  if (!env || typeof env !== 'object') return { ...config };
  const kept = Object.entries(env).filter(([, value]) => value !== PORTABILITY_REDACTED_VALUE);
  return { ...rest, env: Object.fromEntries(kept) };
}

function importRoutines(context: ImportContext): void {
  const { companyId, packageData, deps, staff } = context;
  for (const routine of packageData.autonomy?.routines ?? []) {
    const routineId = deps.routinesRepo.create({
      companyId,
      name: routine.name,
      slug: routine.slug,
      enabled: false,
      triggerKind: routine.triggerKind,
      scheduleJson: JSON.stringify(routine.schedule),
      workKind: routine.workKind,
      workConfigJson: JSON.stringify({
        ...routine.workConfig,
        assigneeId: mapped(staff, routine.workConfig.assigneeId),
      }),
      lastRunStatus: 'never',
      nextRunAt: null,
    });
    context.routines.set(routine.id, routineId);
  }
}

function importBudgets(context: ImportContext): void {
  for (const policy of context.packageData.autonomy?.budgetPolicies ?? []) {
    const scopeRefId = budgetScope(policy, context);
    // Left out rather than widened: a cap for one person is not a cap for the workspace.
    if (!scopeRefId) continue;
    context.deps.budgetsRepo.createPolicy({
      companyId: context.companyId,
      scopeKind: policy.scopeKind,
      scopeRefId,
      period: policy.period,
      hardCapUsd: policy.hardCapUsd,
      warningThresholdPct: policy.warningThresholdPct,
      autoPause: policy.autoPause,
      requireApprovalAboveUsd: policy.requireApprovalAboveUsd,
      enabled: policy.enabled,
    });
  }
}

function budgetScope(policy: BudgetPolicy, context: ImportContext): string | null {
  switch (policy.scopeKind) {
    case 'company':
      return context.companyId;
    case 'employee':
      return mapped(context.staff, policy.scopeRefId);
    case 'runtime-profile':
      return mapped(context.runtimeProfiles, policy.scopeRefId);
    case 'routine':
      return mapped(context.routines, policy.scopeRefId);
    default:
      return null;
  }
}

function importExtensions(context: ImportContext): void {
  const { companyId, packageData, deps } = context;
  for (const extension of packageData.extensions?.extensions ?? []) {
    if (extension.companyId === null) continue;
    const extensionId = deps.extensionsRepo.create({
      companyId,
      kind: extension.kind,
      name: extension.name,
      slug: extension.slug,
      sourceKind: extension.sourceKind,
      sourceRef: extension.sourceRef,
      version: extension.version,
      updateChannel: extension.updateChannel,
      manifestJson: portableManifest(extension),
      requestedCapabilitiesJson: JSON.stringify(extension.requestedCapabilities),
      requestedPathsJson: JSON.stringify(extension.requestedPaths),
      enabled: false,
      trustState: extension.trustState === 'denied' ? 'denied' : 'pending-review',
      runtimeRefId: mapped(context.runtimeProfiles, extension.runtimeRefId),
    });
    context.extensions.set(extension.id, extensionId);
  }
}

/** Without the folder a skill is read from and the server it belongs to: both are of this machine. */
function portableManifest({ manifest }: ExtensionSummary): string | null {
  if (!manifest) return null;
  const { snapshotDir: _folder, runtimeServerId: _server, ...portable } = manifest;
  return JSON.stringify(portable);
}

function importSkillAssignments(context: ImportContext): void {
  const { companyId, packageData, deps, staff } = context;
  for (const assignment of packageData.extensions?.skillAssignments ?? []) {
    const extensionId = mapped(context.extensions, assignment.extensionId);
    const employeeId = mapped(staff, assignment.employeeId);
    // No employee means everyone, so one who is not here must not turn into that.
    if (!extensionId || (assignment.employeeId && !employeeId)) continue;
    deps.skillAssignmentsRepo.create({
      extensionId,
      companyId,
      employeeId,
      enabled: assignment.enabled,
      source: assignment.source,
    });
  }
}

/** What the package allows is ignored. What it denies stays denied on top of the Safe level. */
function importPermissions(context: ImportContext): void {
  const { companyId, packageData, deps } = context;
  for (const safe of SAFE_LEVEL_GRANTS) {
    deps.authorityRepo.createGrant({
      scopeKind: 'company',
      scopeId: companyId,
      ...safe,
      permission: 'allow',
    });
  }
  for (const grant of packageData.extensions?.authorityGrants ?? []) {
    const scopeId = permissionScope(grant, context);
    if (!scopeId || (grant.permission !== 'deny' && grant.permission !== 'prompt')) continue;
    deps.authorityRepo.createGrant({
      scopeKind: grant.scopeKind,
      scopeId,
      resourceKind: grant.resourceKind,
      resourceId: grant.resourceId,
      permission: grant.permission,
      metadataJson: grant.metadata ? JSON.stringify(grant.metadata) : null,
    });
  }
}

function permissionScope(grant: AuthorityGrant, context: ImportContext): string | null {
  switch (grant.scopeKind) {
    case 'company':
      return context.companyId;
    case 'employee':
      return mapped(context.staff, grant.scopeId);
    case 'extension':
      return mapped(context.extensions, grant.scopeId);
    default:
      return null;
  }
}
