/** The sentences the command palette shows, and the names they use for the ids a command carries. */

import type { IntentName, ResolvedEntity } from '@team-x/intelligence';

/** Names found for the ids of one command. A name that was not found is left out. */
export interface CommandNames {
  employee?: string;
  manager?: string;
  ticket?: string;
  meeting?: string;
  role?: string;
  newRole?: string;
}

export interface NameSources {
  employeesList(req: { companyId: string }): Promise<{ id: string; name: string }[]>;
  ticketTitle?(ticketId: string, companyId: string): Promise<string | null>;
}

interface RoleAndMeetingLookup {
  resolveRole(query: string): Promise<ResolvedEntity<unknown>>;
  resolveMeeting(query: string, companyId: string): Promise<ResolvedEntity<unknown>>;
}

type Fields = Record<string, unknown>;

const fieldsOf = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;

/** Roles keep their id and name on `frontmatter`, meetings are named by their agenda. */
function identityOf(entity: ResolvedEntity<unknown> | undefined): { id?: string; name?: string } {
  if (entity?.kind !== 'unique') return {};
  const fields = fieldsOf(entity.value);
  const role = fieldsOf(fields.frontmatter);
  return {
    id: text(role.id) ?? text(fields.id),
    name: text(role.name) ?? text(fields.name) ?? text(fields.title) ?? text(fields.agenda),
  };
}

/** Gives a meeting the `title` the slot filler reads for its confirmation. */
export function withTitle(entity: ResolvedEntity<unknown>): ResolvedEntity<unknown> {
  const title = identityOf(entity).name;
  if (entity.kind !== 'unique' || title === undefined) return entity;
  return { kind: 'unique', value: { ...fieldsOf(entity.value), title } };
}

export function namesFromResolved(
  resolved: Record<string, ResolvedEntity<unknown> | undefined>,
): CommandNames {
  return {
    employee: identityOf(resolved.employeeQuery).name,
    manager: identityOf(resolved.managerQuery).name,
    ticket: identityOf(resolved.ticketQuery).name,
    meeting: identityOf(resolved.meetingQuery).name,
    role: identityOf(resolved.roleQuery).name,
    newRole: identityOf(resolved.newRoleQuery).name,
  };
}

/** Looks up the names behind ids. The resolver also matches loosely, so its answer must carry the id. */
export async function lookUpNames(
  companyId: string,
  entities: Record<string, string>,
  sources: NameSources,
  resolver: RoleAndMeetingLookup,
): Promise<CommandNames> {
  const { employeeId, ticketId, meetingId, newLevel } = entities;
  const exactName = async (id: string, lookup: Promise<ResolvedEntity<unknown>>) => {
    const found = identityOf(await lookup);
    return found.id === id ? found.name : undefined;
  };
  const quietly = async (find: () => Promise<string | null | undefined>) => {
    try {
      return text(await find());
    } catch {
      return undefined;
    }
  };

  return {
    employee: employeeId
      ? await quietly(async () => {
          const employees = await sources.employeesList({ companyId });
          return employees.find((employee) => employee.id === employeeId)?.name;
        })
      : undefined,
    ticket: ticketId
      ? await quietly(async () => sources.ticketTitle?.(ticketId, companyId))
      : undefined,
    meeting: meetingId
      ? await quietly(() => exactName(meetingId, resolver.resolveMeeting(meetingId, companyId)))
      : undefined,
    newRole: newLevel
      ? await quietly(() => exactName(newLevel, resolver.resolveRole(newLevel)))
      : undefined,
  };
}

const ticketIn = (names: CommandNames, unnamed: 'this' | 'the') =>
  names.ticket ? `ticket "${names.ticket}"` : `${unnamed} ticket`;

const meetingIn = (names: CommandNames, unnamed: 'this' | 'the') =>
  names.meeting ? `meeting "${names.meeting}"` : `${unnamed} meeting`;

/** What a command that is ready to run will do. */
export function readySummary(
  intent: IntentName,
  entities: Record<string, string>,
  names: CommandNames,
): string {
  switch (intent) {
    case 'hire_employee': {
      const role = `Hire a ${names.role ?? 'new employee'}`;
      return names.manager ? `${role} reporting to ${names.manager}` : role;
    }
    case 'assign_ticket':
      return `Assign ${ticketIn(names, 'this')} to ${names.employee ?? 'this employee'}`;
    case 'create_ticket':
      return `File ticket: ${entities.title}`;
    case 'reopen_ticket':
      return `Reopen ${ticketIn(names, 'this')}`;
    case 'create_project':
      return `Start project: ${entities.name}`;
    case 'create_goal':
      return `Set goal: ${entities.title}`;
    case 'call_meeting':
      return `Call meeting: ${entities.agenda}`;
    case 'check_status':
      return 'Check team status';
    case 'show_view':
      return `Show view: ${entities.view}`;
    case 'search_vault':
      return `Search vault: ${entities.query}`;
    case 'complex_request':
      return 'Delegate to the Copilot Agent';
    default:
      return intent;
  }
}

/** The question asked before a command that cannot be undone. */
export function confirmationSummary(
  intent: IntentName,
  entities: Record<string, string>,
  names: CommandNames,
): string {
  switch (intent) {
    case 'fire_employee':
      return `Fire ${names.employee ?? 'this employee'}?`;
    case 'close_ticket':
      return `Close ${ticketIn(names, 'this')}?`;
    case 'end_meeting':
      return `End ${meetingIn(names, 'this')}?`;
    case 'promote_employee':
      return `Promote ${names.employee ?? 'this employee'} to ${names.newRole ?? entities.newLevel}?`;
    default:
      return `Confirm ${intent}?`;
  }
}

/** What a command on an existing employee, ticket or meeting did. */
export function doneSummary(
  intent:
    | 'fire_employee'
    | 'promote_employee'
    | 'assign_ticket'
    | 'close_ticket'
    | 'reopen_ticket'
    | 'end_meeting',
  entities: Record<string, string>,
  names: CommandNames,
): string {
  const employee = names.employee ?? 'the employee';
  switch (intent) {
    case 'fire_employee':
      return `Completed: fired ${employee}`;
    case 'promote_employee':
      return `Completed: promoted ${employee} to ${names.newRole ?? entities.newLevel}`;
    case 'assign_ticket':
      return `Completed: assigned ${ticketIn(names, 'the')} to ${employee}`;
    case 'close_ticket':
      return `Completed: closed ${ticketIn(names, 'the')}`;
    case 'reopen_ticket':
      return `Completed: reopened ${ticketIn(names, 'the')}`;
    case 'end_meeting':
      return `Completed: ended ${meetingIn(names, 'the')}`;
  }
}
