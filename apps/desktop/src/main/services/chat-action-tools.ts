import { basename } from 'node:path';

import type { ToolSpec } from '@team-x/provider-router';
import { type RoleSpec, normalizeLevel } from '@team-x/shared-types';
import { nanoid } from 'nanoid';

import type { CreateEmployeeInput, EmployeeRow } from '../db/repos/employees.js';

/** Canonical (hyphenated) levels allowed to hire. Compare via `normalizeLevel`. */
const HIRE_LEVELS = new Set(['officer', 'senior-management', 'management', 'system']);

export interface ChatActionEmployeesRepo {
  create(input: CreateEmployeeInput): string;
  listVisibleByCompany(companyId: string): EmployeeRow[];
}

export interface ChatActionRoleLookup {
  listRoles(): RoleSpec[];
}

export interface ChatActionBus {
  emit<T>(input: {
    type: string;
    companyId: string;
    actorId: string;
    actorKind: string;
    payload: T;
  }): unknown;
}

export interface BuildChatActionToolsArgs {
  readonly companyId: string;
  readonly actorId: string;
  readonly actorLevel: string;
  readonly employeesRepo: ChatActionEmployeesRepo;
  readonly roleLookup: ChatActionRoleLookup;
  readonly bus: ChatActionBus;
  readonly now?: () => number;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function roleAlias(spec: RoleSpec): string {
  return basename(spec.sourcePath, '.md').toLowerCase();
}

function roleInitials(spec: RoleSpec): string {
  return spec.frontmatter.name
    .split(/\s+/)
    .map((token) => token[0] ?? '')
    .join('')
    .toLowerCase();
}

/** The one role a query names, or what the tool tells the model when it is none or several. */
function findRole(
  roleLookup: ChatActionRoleLookup,
  query: unknown,
):
  | { spec: RoleSpec }
  | { success: false; state: 'blocked'; error: string; candidates?: unknown[] } {
  const roleQuery = typeof query === 'string' ? query.trim() : '';
  const needle = normalize(roleQuery);
  if (!needle) return { success: false, state: 'blocked', error: 'roleQuery is required.' };

  const names = (spec: RoleSpec): string[] => [
    normalize(spec.frontmatter.id),
    normalize(spec.frontmatter.name),
    normalize(spec.frontmatter.level),
    roleAlias(spec),
    roleInitials(spec),
  ];
  const roles = roleLookup.listRoles();
  const exact = roles.filter((spec) => names(spec).includes(needle));
  const matches =
    exact.length > 0
      ? exact
      : roles.filter((spec) =>
          names(spec).some((name) => name.includes(needle) || needle.includes(name)),
        );

  const [spec, ...others] = matches;
  if (!spec) return { success: false, state: 'blocked', error: `No role matched "${roleQuery}".` };
  if (others.length === 0) return { spec };
  return {
    success: false,
    state: 'blocked',
    error: `Multiple roles matched "${roleQuery}". Use a more specific title or id.`,
    candidates: matches.slice(0, 5).map(({ frontmatter }) => ({
      roleId: frontmatter.id,
      title: frontmatter.name,
    })),
  };
}

function defaultHireName(): string {
  return `New Hire ${nanoid(6)}`;
}

function findRoleStaffing(args: BuildChatActionToolsArgs, roleId: string): EmployeeRow | undefined {
  return args.employeesRepo
    .listVisibleByCompany(args.companyId)
    .find((employee) => employee.roleId === roleId);
}

function buildCheckRoleStaffingTool(args: BuildChatActionToolsArgs): ToolSpec {
  return {
    name: 'check_role_staffing',
    description:
      'Check whether a role is currently staffed and by whom. Use this before promising a hire, replacement, or reassignment.',
    inputSchema: {
      type: 'object',
      properties: {
        roleQuery: {
          type: 'string',
          description:
            'Role title, role id, or alias to inspect. Example: "Chief Marketing Officer" or "CMO".',
        },
      },
      required: ['roleQuery'],
    },
    execute: async (rawArgs: unknown): Promise<unknown> => {
      const input = rawArgs as { roleQuery?: unknown };
      const role = findRole(args.roleLookup, input.roleQuery);
      if ('error' in role) return role;

      const staffed = findRoleStaffing(args, role.spec.frontmatter.id);
      return {
        success: true,
        state: 'completed',
        staffed: staffed !== undefined,
        roleId: role.spec.frontmatter.id,
        title: role.spec.frontmatter.name,
        employee: staffed
          ? {
              employeeId: staffed.id,
              name: staffed.name,
              title: staffed.title,
              level: staffed.level,
            }
          : null,
        message:
          staffed !== undefined
            ? `${role.spec.frontmatter.name} is currently staffed by ${staffed.name}.`
            : `${role.spec.frontmatter.name} is currently unstaffed.`,
      };
    },
  };
}

function buildHireEmployeeTool(args: BuildChatActionToolsArgs): ToolSpec | null {
  // `actorLevel` is the employee row's level, which carries the role-pack
  // spelling (`senior_management`); the roster is keyed on the canonical form.
  if (!HIRE_LEVELS.has(normalizeLevel(args.actorLevel))) {
    return null;
  }

  return {
    name: 'hire_employee',
    description:
      'Hire a new employee or agent into the company. Use this when you have decided to onboard a role. ' +
      'Pass a role title or alias such as "Chief Marketing Officer" or "CMO".',
    inputSchema: {
      type: 'object',
      properties: {
        roleQuery: {
          type: 'string',
          description:
            'Role title, role id, or alias to hire. Example: "Chief Marketing Officer" or "CMO".',
        },
        name: {
          type: 'string',
          description: 'Optional display name. Omit this to use a temporary placeholder name.',
        },
      },
      required: ['roleQuery'],
    },
    execute: async (rawArgs: unknown): Promise<unknown> => {
      const input = rawArgs as { roleQuery?: unknown; name?: unknown };
      const role = findRole(args.roleLookup, input.roleQuery);
      if ('error' in role) return role;

      const existing = findRoleStaffing(args, role.spec.frontmatter.id);
      if (existing) {
        return {
          success: false,
          state: 'blocked',
          error: `${role.spec.frontmatter.name} is already staffed by ${existing.name}.`,
          employeeId: existing.id,
        };
      }

      const name =
        typeof input.name === 'string' && input.name.trim().length > 0
          ? input.name.trim()
          : defaultHireName();

      const employeeId = args.employeesRepo.create({
        companyId: args.companyId,
        rolePackId: 'strategia-official',
        roleId: role.spec.frontmatter.id,
        roleMdSha: role.spec.sha256,
        level: role.spec.frontmatter.level,
        name,
        title: role.spec.frontmatter.name,
        toolsAllowed: role.spec.frontmatter.tools_allowed ?? [],
        toolsDenied: role.spec.frontmatter.tools_denied ?? [],
      });

      const created = args.employeesRepo
        .listVisibleByCompany(args.companyId)
        .find((employee) => employee.id === employeeId);
      if (!created) {
        return {
          success: false,
          state: 'blocked',
          error: `${role.spec.frontmatter.name} could not be verified after creation.`,
          employeeId,
        };
      }

      try {
        args.bus.emit({
          type: 'employee.hired',
          companyId: args.companyId,
          actorId: args.actorId,
          actorKind: 'employee',
          payload: {
            employeeId,
            companyId: args.companyId,
            roleId: role.spec.frontmatter.id,
            level: role.spec.frontmatter.level,
            name: created.name,
            title: role.spec.frontmatter.name,
            hiredAt: (args.now ?? Date.now)(),
          },
        });
      } catch {
        // Non-fatal: the durable row already exists.
      }

      return {
        success: true,
        state: 'completed',
        employeeId,
        name: created.name,
        title: created.title,
        roleId: created.roleId,
        nextAction:
          'Onboard this hire against the active ticket or project now, then start the first concrete work item in this thread.',
        onboarding: {
          employeeId,
          roleId: created.roleId,
          title: created.title,
          instruction:
            'Introduce the active ticket/project context, constraints, success criteria, and immediate first assignment. Do not defer to a future report unless the user or source record supplied that deadline.',
        },
        message: `${role.spec.frontmatter.name} hired and verified in the company roster. Onboard them against the active ticket or project now; do not defer to a future report unless the user supplied that deadline.`,
      };
    },
  };
}

export function buildChatActionTools(args: BuildChatActionToolsArgs): ToolSpec[] {
  const tools: ToolSpec[] = [buildCheckRoleStaffingTool(args)];
  const hireTool = buildHireEmployeeTool(args);
  if (hireTool) {
    tools.push(hireTool);
  }
  return tools;
}
