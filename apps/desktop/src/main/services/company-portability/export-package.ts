/** Assembles everything a workspace takes along into one package. */

import {
  type AuthorityGrant,
  COMPANY_PACKAGE_SECTIONS,
  type CompanyPackage,
  type CompanyPackageCompanySnapshot,
  type CompanyPackageMode,
  type CompanyPackageSection,
  type CompanySettings,
  type Employee,
  type ExtensionSummary,
  type Goal,
  type Project,
  type Routine,
  type Ticket,
} from '@team-x/shared-types';
import { nanoid } from 'nanoid';

import { parseCompanySettings, parseRecord, parseStringArray } from '../../db/json-columns.js';
import type { CompanyRow } from '../../db/repos/companies.js';
import { type EmployeeRow, FIRED_STATUS } from '../../db/repos/employees.js';
import type { AuthorityGrantRow, ExtensionRow } from '../../db/repos/extensions.js';
import type { GoalRow } from '../../db/repos/goals.js';
import type { ProjectRow } from '../../db/repos/projects.js';
import type { TicketRow } from '../../db/repos/tickets.js';

import type { CompanyPortabilityServiceDeps } from './dependencies.js';
import { PORTABILITY_PACKAGE_VERSION } from './package-source.js';
import {
  sanitizeAuthorityGrant,
  sanitizeCompanySettings,
  sanitizeExtensionSummary,
  sanitizeRuntimeProfile,
} from './redaction.js';

function rowToCompanySnapshot(
  row: CompanyRow,
  settings: CompanySettings,
): CompanyPackageCompanySnapshot {
  return {
    name: row.name,
    slug: row.slug,
    icon: row.icon,
    theme: row.theme,
    settings,
  };
}

function rowToEmployee(row: EmployeeRow): Employee {
  const employee: Employee = {
    id: row.id,
    companyId: row.companyId,
    rolePackId: row.rolePackId,
    roleId: row.roleId,
    roleMdSha: row.roleMdSha,
    level: row.level,
    name: row.name,
    title: row.title,
    status: row.status as Employee['status'],
    createdAt: row.createdAt,
  };
  if (row.modelPref !== null) employee.modelPref = row.modelPref;
  if (row.providerPref !== null) employee.providerPref = row.providerPref;
  if (row.avatar !== null) employee.avatar = row.avatar;
  return employee;
}

function rowToGoal(row: GoalRow): Goal {
  return {
    id: row.id,
    companyId: row.companyId,
    title: row.title,
    description: row.description,
    status: row.status as Goal['status'],
    progressPct: row.progressPct,
    targetDate: row.targetDate,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToProject(row: ProjectRow): Project {
  return {
    id: row.id,
    companyId: row.companyId,
    goalId: row.goalId,
    title: row.title,
    description: row.description,
    status: row.status as Project['status'],
    leadId: row.leadId,
    priority: row.priority as Project['priority'],
    targetDate: row.targetDate,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    companyId: row.companyId,
    title: row.title,
    description: row.description,
    status: row.status as Ticket['status'],
    priority: row.priority as Ticket['priority'],
    assigneeId: row.assigneeId,
    reporterId: row.reporterId,
    reporterKind: row.reporterKind as Ticket['reporterKind'],
    labelsJson: row.labelsJson,
    dependenciesJson: row.dependenciesJson,
    slaHours: row.slaHours,
    dueAt: row.dueAt,
    threadId: row.threadId,
    goalId: row.goalId,
    parentTicketId: row.parentTicketId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    closedAt: row.closedAt,
  };
}

function rowToExtensionSummary(row: ExtensionRow): ExtensionSummary {
  return {
    id: row.id,
    kind: row.kind as ExtensionSummary['kind'],
    companyId: row.companyId,
    name: row.name,
    slug: row.slug,
    sourceKind: row.sourceKind as ExtensionSummary['sourceKind'],
    sourceRef: row.sourceRef,
    version: row.version,
    updateChannel: row.updateChannel,
    manifest: parseRecord(row.manifestJson),
    requestedCapabilities: parseStringArray(row.requestedCapabilitiesJson),
    requestedPaths: parseStringArray(row.requestedPathsJson),
    enabled: row.enabled,
    trustState: row.trustState as ExtensionSummary['trustState'],
    runtimeRefId: row.runtimeRefId,
    installedAt: row.installedAt,
    updatedAt: row.updatedAt,
  };
}

function rowToAuthorityGrant(row: AuthorityGrantRow): AuthorityGrant {
  return {
    id: row.id,
    scopeKind: row.scopeKind as AuthorityGrant['scopeKind'],
    scopeId: row.scopeId,
    resourceKind: row.resourceKind as AuthorityGrant['resourceKind'],
    resourceId: row.resourceId,
    permission: row.permission as AuthorityGrant['permission'],
    metadata: parseRecord(row.metadataJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function sanitizeRoutine(routine: Routine, mode: CompanyPackageMode): Routine {
  if (mode !== 'template') return routine;
  return {
    ...routine,
    lastRunStatus: 'never',
    lastRunMessage: null,
    lastRunAt: null,
    nextRunAt: null,
  };
}

function normalizeEmployeeForMode(employee: Employee, mode: CompanyPackageMode): Employee {
  if (mode !== 'template' || employee.status === FIRED_STATUS) return employee;
  return {
    ...employee,
    status: 'idle',
  };
}

function deriveSections(packageData: CompanyPackage): CompanyPackageSection[] {
  const included = new Set<CompanyPackageSection>(['company']);
  if (packageData.employees && packageData.employees.length > 0) included.add('employees');
  if (packageData.orgEdges && packageData.orgEdges.length > 0) included.add('org');
  if (
    packageData.autonomy &&
    ((packageData.autonomy.runtimeProfiles?.length ?? 0) > 0 ||
      (packageData.autonomy.routines?.length ?? 0) > 0 ||
      (packageData.autonomy.budgetPolicies?.length ?? 0) > 0)
  ) {
    included.add('autonomy');
  }
  if (
    packageData.extensions &&
    ((packageData.extensions.extensions?.length ?? 0) > 0 ||
      (packageData.extensions.authorityGrants?.length ?? 0) > 0 ||
      (packageData.extensions.skillAssignments?.length ?? 0) > 0)
  ) {
    included.add('extensions');
  }
  if (packageData.projects && packageData.projects.length > 0) included.add('projects');
  if (packageData.goals && packageData.goals.length > 0) included.add('goals');
  if (packageData.tickets && packageData.tickets.length > 0) included.add('tickets');
  if (packageData.starterAssets && packageData.starterAssets.length > 0)
    included.add('starter-assets');
  return COMPANY_PACKAGE_SECTIONS.filter((section) => included.has(section));
}

/** The live work of a workspace. A template leaves all of it behind. */
function collectWork(companyId: string, deps: CompanyPortabilityServiceDeps) {
  const projects = deps.projectsRepo.listByCompany(companyId).map(rowToProject);
  return {
    goals: deps.goalsRepo.listByCompany(companyId).map(rowToGoal),
    projects,
    tickets: deps.ticketsRepo.listByCompany(companyId).map(rowToTicket),
    projectTicketLinks: projects.flatMap((project) =>
      deps.projectsRepo
        .listTickets(project.id)
        .map((ticketId) => ({ projectId: project.id, ticketId })),
    ),
  };
}

/** Everyone who works here, and those who were fired but whose name is still on exported work. */
function listExportedEmployees(
  companyId: string,
  work: Partial<ReturnType<typeof collectWork>>,
  deps: CompanyPortabilityServiceDeps,
): Employee[] {
  const named = new Set<string | null>([
    ...(work.tickets ?? []).flatMap((ticket) => [ticket.assigneeId, ticket.reporterId]),
    ...(work.projects ?? []).map((project) => project.leadId),
  ]);
  return deps.employeesRepo
    .listVisibleByCompany(companyId, { includeFired: true })
    .filter((row) => row.status !== FIRED_STATUS || named.has(row.id))
    .map(rowToEmployee);
}

export function buildCompanyPackage(
  company: CompanyRow,
  mode: CompanyPackageMode,
  exported: { at: string; byOperatorId: string },
  deps: CompanyPortabilityServiceDeps,
): CompanyPackage {
  const redactions = new Set<string>();
  const compatibility = new Set<string>();
  const settings = parseCompanySettings(company.settingsJson);

  const work = mode === 'workspace-export' ? collectWork(company.id, deps) : {};
  const employees = listExportedEmployees(company.id, work, deps).map((employee) =>
    normalizeEmployeeForMode(employee, mode),
  );
  const staff = new Set(
    employees.filter(({ status }) => status !== FIRED_STATUS).map(({ id }) => id),
  );
  const orgEdges = deps.orgEdgesRepo
    .listByCompany(company.id)
    .filter((edge) => staff.has(edge.managerId) && staff.has(edge.reportId))
    .map(({ managerId, reportId }) => ({ managerId, reportId }));

  const runtimeProfiles = deps.runtimeProfilesService
    .list(company.id)
    .map((profile) => sanitizeRuntimeProfile(profile, mode, redactions, compatibility));
  const routines = deps.routineService
    .list(company.id)
    .map((routine) => sanitizeRoutine(routine, mode));
  const budgetPolicies = deps.budgetGovernanceService
    .listPolicies(company.id)
    .filter((policy) => policy.scopeKind !== 'employee' || staff.has(policy.scopeRefId));

  // What every workspace on this machine shares is not part of this one.
  const extensions = deps.extensionsRegistry
    .listByCompany(company.id)
    .filter((row) => row.companyId !== null)
    .map(rowToExtensionSummary)
    .map((extension) => sanitizeExtensionSummary(extension, redactions, compatibility));
  const authorityGrants = deps.authorityRepo
    .listByCompany(company.id)
    .map(rowToAuthorityGrant)
    .map((grant) => sanitizeAuthorityGrant(grant, redactions));
  const skillAssignments = deps.skillsService.listAssignments(company.id);

  const packageData: CompanyPackage = {
    manifest: {
      packageId: nanoid(),
      packageVersion: PORTABILITY_PACKAGE_VERSION,
      mode,
      workspaceOriginId: company.workspaceOriginId ?? company.id,
      companyOriginId: company.companyOriginId ?? company.id,
      sourceAppVersion: deps.appVersion,
      exportedAt: exported.at,
      exportedByOperatorId: exported.byOperatorId,
      sharingMode: settings.sharing?.mode ?? 'local',
      sections: [],
      redactions: [],
      compatibility: [],
    },
    company: rowToCompanySnapshot(company, sanitizeCompanySettings(settings, redactions)),
    employees,
    orgEdges,
    autonomy:
      runtimeProfiles.length > 0 || routines.length > 0 || budgetPolicies.length > 0
        ? { runtimeProfiles, routines, budgetPolicies }
        : undefined,
    extensions:
      extensions.length > 0 || authorityGrants.length > 0 || skillAssignments.length > 0
        ? { extensions, authorityGrants, skillAssignments }
        : undefined,
    ...work,
  };
  packageData.manifest.sections = deriveSections(packageData);
  packageData.manifest.redactions = Array.from(redactions).sort();
  packageData.manifest.compatibility = Array.from(compatibility).sort();
  return packageData;
}
