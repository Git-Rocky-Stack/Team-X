/** What moving a workspace in or out needs from the rest of the app. */

import type {
  BudgetPolicy,
  CompanyPackageManifest,
  CompanyPackageMode,
  CompanyPackageSecretBinding,
  Routine,
  RuntimeProfileSummary,
  SkillAssignment,
} from '@team-x/shared-types';

import type { BudgetPolicyRow, CreateBudgetPolicyInput } from '../../db/repos/budgets.js';
import type {
  CompanyRow,
  CreateCompanyInput,
  UpdateCompanyInput,
} from '../../db/repos/companies.js';
import type { EmployeeRow, ListEmployeesOptions } from '../../db/repos/employees.js';
import type {
  AuthorityGrantRow,
  CreateAuthorityGrantInput,
  CreateExtensionInput,
  CreateSkillAssignmentInput,
  ExtensionRow,
} from '../../db/repos/extensions.js';
import type { GoalRow, UpdateGoalInput } from '../../db/repos/goals.js';
import type { OrgEdgeRow, SetManagerInput } from '../../db/repos/orgchart.js';
import type { ProjectRow, UpdateProjectInput } from '../../db/repos/projects.js';
import type { CreateRoutineInput } from '../../db/repos/routines.js';
import type { CreateRuntimeProfileInput } from '../../db/repos/runtime-profiles.js';
import type { TicketRow, UpdateTicketInput } from '../../db/repos/tickets.js';

export interface PackageFetchResponse {
  ok: boolean;
  status: number;
  statusText: string;
  text(): Promise<string>;
}

export type PackageFetch = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<PackageFetchResponse>;

export interface PortabilityCompaniesRepo {
  create(input: CreateCompanyInput): string;
  getById(id: string): CompanyRow | null;
  getBySlug(slug: string): CompanyRow | null;
  update(id: string, patch: UpdateCompanyInput): void;
}

export interface PortabilityEmployeesRepo {
  create(input: {
    companyId: string;
    rolePackId: string;
    roleId: string;
    roleMdSha: string;
    level: string;
    name: string;
    title: string;
    status?: string;
    modelPref?: string;
    providerPref?: string;
    avatar?: string;
    toolsAllowed?: string[];
    toolsDenied?: string[];
  }): string;
  listVisibleByCompany(companyId: string, options?: ListEmployeesOptions): EmployeeRow[];
}

export interface PortabilityOrgEdgesRepo {
  listByCompany(companyId: string): OrgEdgeRow[];
  setManager(input: SetManagerInput): { edgeId: string; previousManagerId: string | null };
}

export interface PortabilityGoalsRepo {
  create(input: {
    companyId: string;
    title: string;
    description?: string;
    status?: string;
    targetDate?: number | null;
  }): string;
  listByCompany(companyId: string): GoalRow[];
  update(id: string, input: UpdateGoalInput): void;
}

export interface PortabilityProjectsRepo {
  create(input: {
    companyId: string;
    goalId?: string | null;
    title: string;
    description?: string;
    leadId?: string | null;
    priority?: string;
    status?: string;
    targetDate?: number | null;
  }): string;
  linkTicket(projectId: string, ticketId: string): void;
  listByCompany(companyId: string): ProjectRow[];
  listTickets(projectId: string): string[];
  update(id: string, input: UpdateProjectInput): void;
}

export interface PortabilityTicketsRepo {
  create(input: {
    companyId: string;
    title: string;
    description?: string;
    priority?: string;
    status?: string;
    assigneeId?: string | null;
    reporterId: string;
    reporterKind?: string;
    labelsJson?: string;
    dependenciesJson?: string;
    slaHours?: number | null;
    dueAt?: number | null;
    threadId?: string | null;
    closedAt?: number | null;
  }): string;
  listByCompany(companyId: string): TicketRow[];
  update(id: string, input: UpdateTicketInput): void;
}

export interface PortabilityRuntimeProfilesService {
  list(companyId: string): RuntimeProfileSummary[];
}

export interface PortabilityRuntimeProfilesRepo {
  create(input: CreateRuntimeProfileInput): string;
  upsertBinding(input: {
    companyId: string;
    employeeId: string;
    runtimeProfileId: string;
  }): { id: string };
}

export interface PortabilityRoutineService {
  list(companyId: string): Routine[];
  start?(companyId: string): void;
}

export interface PortabilityRoutinesRepo {
  create(input: CreateRoutineInput): string;
}

export interface PortabilityBudgetGovernanceService {
  listPolicies(companyId: string): BudgetPolicy[];
}

export interface PortabilityBudgetsRepo {
  createPolicy(input: CreateBudgetPolicyInput): string;
  listPoliciesByCompany(companyId: string): BudgetPolicyRow[];
}

export interface PortabilityExtensionsRegistry {
  listByCompany(companyId: string): ExtensionRow[];
}

export interface PortabilityExtensionsRepo {
  create(input: CreateExtensionInput): string;
  listByCompany(companyId: string): ExtensionRow[];
}

export interface PortabilitySkillsService {
  listAssignments(companyId: string): SkillAssignment[];
}

export interface PortabilitySkillAssignmentsRepo {
  create(input: CreateSkillAssignmentInput): string;
}

export interface PortabilityAuthorityRepo {
  createGrant(input: CreateAuthorityGrantInput): string;
  listByCompany(companyId: string): AuthorityGrantRow[];
}

export interface PortabilityOperatorAccessService {
  ensureLocalOwnerForCompany(companyId: string): { operatorId: string; membershipId: string };
}

export interface PortabilityRoleLookup {
  getSpec(
    roleId: string,
  ): { frontmatter: { tools_allowed?: string[]; tools_denied?: string[] } } | null;
}

export interface EnsureSystemForCompanyResult {
  agentEmployeeId: string;
  copilotEmployeeId: string;
  agentCreated: boolean;
  copilotCreated: boolean;
}

export interface ExportCompanyPackageInput {
  companyId: string;
  mode: CompanyPackageMode;
}

export interface ExportCompanyPackageResult {
  packagePath: string;
  manifest: CompanyPackageManifest;
}

export interface ImportCompanyPackageInput {
  packagePath?: string;
  packageRef?: string;
  name?: string;
  slug?: string;
  secretBindings?: CompanyPackageSecretBinding[];
}

export interface ImportCompanyPackageResult {
  companyId: string;
  manifest: CompanyPackageManifest;
}

export interface CompanyPortabilityServiceDeps {
  companiesRepo: PortabilityCompaniesRepo;
  employeesRepo: PortabilityEmployeesRepo;
  orgEdgesRepo: PortabilityOrgEdgesRepo;
  goalsRepo: PortabilityGoalsRepo;
  projectsRepo: PortabilityProjectsRepo;
  ticketsRepo: PortabilityTicketsRepo;
  runtimeProfilesService: PortabilityRuntimeProfilesService;
  runtimeProfilesRepo: PortabilityRuntimeProfilesRepo;
  routineService: PortabilityRoutineService;
  routinesRepo: PortabilityRoutinesRepo;
  budgetGovernanceService: PortabilityBudgetGovernanceService;
  budgetsRepo: PortabilityBudgetsRepo;
  extensionsRegistry: PortabilityExtensionsRegistry;
  extensionsRepo: PortabilityExtensionsRepo;
  skillsService: PortabilitySkillsService;
  skillAssignmentsRepo: PortabilitySkillAssignmentsRepo;
  authorityRepo: PortabilityAuthorityRepo;
  operatorAccessService: PortabilityOperatorAccessService;
  ensureSystemForCompany?: (companyId: string) => EnsureSystemForCompanyResult;
  /** Whether a provider is set up under Settings, Providers here. */
  providerExists: (providerId: string) => boolean;
  exportRootDir: string;
  appVersion: string;
  roleLookup: PortabilityRoleLookup;
  /**
   * Keeps everything `work` writes, or nothing when it throws. The database
   * commits as soon as `work` returns, so there can be no await inside it.
   */
  runInTransaction: <T>(work: () => T) => T;
  fetch?: PackageFetch;
  now?: () => Date;
}
