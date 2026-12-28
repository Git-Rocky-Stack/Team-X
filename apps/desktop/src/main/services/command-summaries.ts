/** The sentences the command palette shows, and the names they use for the ids a command carries. */

import {
  type IntentName,
  type ResolvedEntity,
  extractEntityId,
  tellApart,
  withDetail,
} from '@team-x/intelligence';

/**
 * Names found for the ids of one command, as a sentence shows them: titles in quotes, and with what
 * tells a record from others of the same name. A name that was not found is left out.
 */
export interface CommandNames {
  employee?: string;
  manager?: string;
  assignee?: string;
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

/** Roles keep their name on `frontmatter`, meetings are named by their agenda. */
function nameOf(value: unknown): string | undefined {
  const fields = fieldsOf(value);
  const role = fieldsOf(fields.frontmatter);
  return text(role.name) ?? text(fields.name) ?? text(fields.title) ?? text(fields.agenda);
}

/** `mark` goes around the name, for titles. */
function named(entity: ResolvedEntity<unknown> | undefined, mark = ''): string | undefined {
  if (entity?.kind !== 'unique') return undefined;
  const name = nameOf(entity.value);
  return name && withDetail(`${mark}${name}${mark}`, entity.detail);
}

/** Gives meetings the `title` the slot filler reads for its options and its confirmation. */
export function withTitle(entity: ResolvedEntity<unknown>): ResolvedEntity<unknown> {
  const titled = (value: unknown) => {
    const title = nameOf(value);
    return title === undefined ? value : { ...fieldsOf(value), title };
  };
  switch (entity.kind) {
    case 'unique':
      return { kind: 'unique', value: titled(entity.value) };
    case 'ambiguous':
      return { kind: 'ambiguous', candidates: entity.candidates.map(titled) };
    case 'not_found':
      return entity;
  }
}

export function namesFromResolved(
  resolved: Record<string, ResolvedEntity<unknown> | undefined>,
): CommandNames {
  return {
    employee: named(resolved.employeeQuery),
    manager: named(resolved.managerQuery),
    assignee: named(resolved.assigneeQuery),
    ticket: named(resolved.ticketQuery, '"'),
    meeting: named(resolved.meetingQuery, '"'),
    role: named(resolved.roleQuery),
    newRole: named(resolved.newRoleQuery),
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
  const exact = async (id: string, lookup: Promise<ResolvedEntity<unknown>>) => {
    const found = await lookup;
    return found.kind === 'unique' && extractEntityId(found.value) === id ? found : undefined;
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
          const index = employees.findIndex((employee) => employee.id === employeeId);
          const name = text(employees[index]?.name);
          return name && withDetail(name, tellApart(employees)[index]);
        })
      : undefined,
    ticket: ticketId
      ? await quietly(async () => {
          const title = text(await sources.ticketTitle?.(ticketId, companyId));
          return title && `"${title}"`;
        })
      : undefined,
    meeting: meetingId
      ? await quietly(async () =>
          named(await exact(meetingId, resolver.resolveMeeting(meetingId, companyId)), '"'),
        )
      : undefined,
    newRole: newLevel
      ? await quietly(async () => named(await exact(newLevel, resolver.resolveRole(newLevel))))
      : undefined,
  };
}

const ticketIn = (names: CommandNames, unnamed: 'this' | 'the') =>
  names.ticket ? `ticket ${names.ticket}` : `${unnamed} ticket`;

const meetingIn = (names: CommandNames, unnamed: 'this' | 'the') =>
  names.meeting ? `meeting ${names.meeting}` : `${unnamed} meeting`;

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
    case 'create_ticket': {
      const priority = entities.priority ? `, ${entities.priority} priority` : '';
      const ticket = `File ticket: ${entities.title}${priority}`;
      return names.assignee ? `${ticket}, assigned to ${names.assignee}` : ticket;
    }
    case 'reopen_ticket':
      return `Reopen ${ticketIn(names, 'this')}`;
    case 'create_project':
      return `Start project: ${entities.name}`;
    case 'create_goal':
      return `Set goal: ${entities.title}`;
    case 'call_meeting': {
      const meeting = `Call meeting: ${entities.agenda}.`;
      return entities.chairId
        ? `${meeting} Only ${names.employee ?? 'the first active employee'} attends. All other work in this workspace waits until you end the meeting. To choose who attends, call it in Meetings.`
        : `${meeting} Nobody can attend, because there are no active employees.`;
    }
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

/** What the model hears for a new project or goal although the palette cannot set it. */
const NOT_SET_HERE: Partial<Record<IntentName, readonly [heard: string, name: string][]>> = {
  create_project: [
    ['leadQuery', 'The lead'],
    ['goalQuery', 'The goal'],
  ],
  create_goal: [['deadline', 'The target date']],
};

/** A sentence about what was named in the command and is not set, or nothing. */
export function notSetHere(intent: IntentName, heard: Record<string, string>): string {
  const [first, second] = (NOT_SET_HERE[intent] ?? [])
    .filter(([key]) => heard[key])
    .map(([, name]) => name);
  if (!first) return '';
  return second
    ? `. ${first} and ${second.toLowerCase()} are not set here.`
    : `. ${first} is not set here.`;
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
