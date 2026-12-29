/** Runs one confirmed command by calling the same IPC handler the screens call. */

import { type IntentName, REQUIRED_SLOTS } from '@team-x/intelligence';
import type { TicketPriority } from '@team-x/shared-types';
import { nanoid } from 'nanoid';

import { type CommandNames, doneSummary } from './command-summaries.js';
import type { CommandHandlers, ExecuteRequest } from './command-types.js';

export function missingRequiredEntity(
  intent: IntentName,
  entities: Record<string, string>,
): string | null {
  const required = REQUIRED_SLOTS[intent] ?? [];
  for (const key of required) {
    const v = entities[key];
    if (typeof v !== 'string' || v.trim().length === 0) {
      return key;
    }
  }
  return null;
}

/** How people name a priority, and the word a ticket has for it. */
const PRIORITY_WORDS: ReadonlyMap<string, TicketPriority> = new Map([
  ['critical', 'critical'],
  ['p0', 'critical'],
  ['urgent', 'critical'],
  ['blocker', 'critical'],
  ['high', 'high'],
  ['p1', 'high'],
  ['medium', 'medium'],
  ['p2', 'medium'],
  ['low', 'low'],
  ['p3', 'low'],
]);

/** The priority a ticket gets for a word. An unknown word is medium; the summary names it before Enter. */
export function ticketPriority(word: string): TicketPriority {
  const plain = word
    .toLowerCase()
    .replace('priority', '')
    .replace(/[^a-z0-9]/g, '');
  return PRIORITY_WORDS.get(plain) ?? 'medium';
}

interface DispatchOutcome {
  resultId?: string | number;
  summary: string;
  /**
   * Agentic-loop run id. Populated only by the `complex_request`
   * branch (M31 T4) — every other dispatcher branch leaves it
   * undefined. `execute()` propagates it to the `ok` ExecuteResult
   * and to the audit event payload so the palette can subscribe to
   * live steps and the Audit view can deep-link to the Copilot
   * thread.
   */
  runId?: string;
  /** System-agent DM thread id paired with `runId`. Same gating. */
  threadId?: string;
}

export async function dispatch(
  req: ExecuteRequest,
  h: CommandHandlers,
  names: CommandNames,
): Promise<DispatchOutcome> {
  // Strongly-typed entity access. `missingRequiredEntity` already gated
  // every required slot in `execute()`, so these reads are safe — but
  // TS's `noUncheckedIndexedAccess` doesn't know that, and we prefer an
  // explicit helper to `!` non-null assertions scattered across every
  // branch.
  const e = req.entities;
  const need = (k: string): string => {
    const v = e[k];
    if (typeof v !== 'string' || v.trim().length === 0) {
      // Unreachable under the `execute()` contract but defensive.
      throw new Error(`missing required entity: ${k}`);
    }
    return v;
  };

  switch (req.intent) {
    case 'hire_employee': {
      // Generate a placeholder name. The `employees.create` IPC handler
      // requires `name`, but the palette flow only captures `roleId`
      // today. A sensible default is the role title — users can rename
      // in the employee card UI. M31 can add a name field to the
      // palette form for richer hire flows.
      const name = e.name?.trim() || defaultEmployeeName();
      const res = await h.employeesCreate({
        companyId: req.companyId,
        roleId: need('roleId'),
        name,
        managerId: e.managerId || undefined,
      });
      return { resultId: res.employeeId, summary: `Completed: hired ${name}` };
    }

    case 'fire_employee': {
      if (!h.employeesFire) {
        throw new Error(
          'employees.fire IPC handler is not registered — wire it in `createIpcHandlers` first',
        );
      }
      const employeeId = need('employeeId');
      await h.employeesFire({ employeeId });
      return { summary: doneSummary(req.intent, e, names) };
    }

    case 'promote_employee': {
      if (!h.employeesPromote) {
        throw new Error(
          'employees.promote IPC handler is not registered — wire it in `createIpcHandlers` first',
        );
      }
      const employeeId = need('employeeId');
      const newLevel = need('newLevel');
      await h.employeesPromote({
        employeeId,
        roleId: e.roleId ?? newLevel,
        newLevel,
      });
      return { summary: doneSummary(req.intent, e, names) };
    }

    case 'assign_ticket': {
      const ticketId = need('ticketId');
      const employeeId = need('employeeId');
      await h.ticketsAssign({ ticketId, assigneeId: employeeId });
      return { summary: doneSummary(req.intent, e, names) };
    }

    case 'create_ticket': {
      const title = need('title');
      const res = await h.ticketsCreate({
        companyId: req.companyId,
        title,
        description: e.description,
        priority: e.priority,
        assigneeId: e.assigneeId,
      });
      return { resultId: res.ticketId, summary: `Completed: filed ticket ${title}` };
    }

    case 'close_ticket': {
      const ticketId = need('ticketId');
      await h.ticketsClose({ ticketId });
      return { summary: doneSummary(req.intent, e, names) };
    }

    case 'reopen_ticket': {
      const ticketId = need('ticketId');
      await h.ticketsReopen({ ticketId });
      return { summary: doneSummary(req.intent, e, names) };
    }

    case 'create_project': {
      const name = need('name');
      const res = await h.projectsCreate({
        companyId: req.companyId,
        title: name,
        description: e.description,
      });
      return { resultId: res.projectId, summary: `Completed: started project ${name}` };
    }

    case 'create_goal': {
      const title = need('title');
      const targetDate = e.targetDate ? Number(e.targetDate) || null : null;
      const res = await h.goalsCreate({
        companyId: req.companyId,
        title,
        description: e.description,
        targetDate,
      });
      return { resultId: res.goalId, summary: `Completed: created goal ${title}` };
    }

    case 'call_meeting': {
      // The palette reads no attendees. Its reading names the chair, who comes alone, and
      // hands over the id. Meetings has the choice of who attends.
      const agenda = need('agenda');
      const employees = await h.employeesList({ companyId: req.companyId });
      const firstActive = meetingChair(employees);
      if (!firstActive) {
        throw new Error('There are no active employees. Hire someone before calling a meeting.');
      }
      const chairId = e.chairId?.trim() || firstActive.id;
      const attendeeIds = e.attendeeIds
        ?.split(',')
        .map((s) => s.trim())
        .filter(Boolean) ?? [chairId];
      const res = await h.meetingsCall({
        companyId: req.companyId,
        chairId,
        attendeeIds,
        agenda,
      });
      return { resultId: res.meetingId, summary: `Completed: called meeting ${agenda}` };
    }

    case 'end_meeting': {
      const meetingId = need('meetingId');
      await h.meetingsEnd({ meetingId });
      return { summary: doneSummary(req.intent, e, names) };
    }

    case 'check_status': {
      const employees = await h.employeesList({ companyId: req.companyId });
      const n = employees.length;
      const activeCount = employees.filter(isEmployed).length;
      return {
        summary: `${n} employee${n === 1 ? '' : 's'} on the team (${activeCount} active).`,
      };
    }

    case 'show_view': {
      // Pure navigation hint — the renderer consumes `summary` + the
      // returned entities to route. No backend call in M30.
      const view = need('view');
      return { summary: `Navigate to ${view}` };
    }

    case 'search_vault': {
      const query = need('query');
      const hits = await h.vaultSearch({
        companyId: req.companyId,
        query,
      });
      const top = hits.slice(0, 5);
      if (top.length === 0) {
        return { summary: `No vault matches for "${query}"` };
      }
      const names = top.map((r) => r.originalName ?? r.id ?? 'unknown').join(', ');
      return {
        summary: `Top ${top.length} vault match${top.length === 1 ? '' : 'es'}: ${names}`,
      };
    }

    case 'complex_request': {
      // M31 T4 — route to the agentic loop. `agenticLoopStart` is
      // optional on the dispatch seam so existing tests (and any
      // partial composition root) still typecheck; absence here is a
      // hard-configuration bug, not a runtime-user bug, so we throw
      // and let `execute()`'s try/catch shape a typed `handler_error`
      // result + append an audit row. Same pattern as
      // `fire_employee` / `promote_employee` above.
      const start = h.agenticLoopStart;
      if (!start) {
        throw new Error('agentic loop not wired — AgenticLoopService missing from CommandHandlers');
      }
      const actorId = req.actorId?.trim() || 'user';
      const text = req.rawText ?? '';
      const { runId, threadId } = await start({
        companyId: req.companyId,
        text,
        actorId,
      });
      return {
        // resultId carries the runId so the Audit view and the command
        // history list can show a stable reference without needing to
        // know about the runId/threadId shape. runId/threadId are also
        // passed through explicitly below for richer renderers.
        resultId: runId,
        summary: 'Delegated: started agentic execution and the step log is streaming live',
        runId,
        threadId,
      };
    }

    default: {
      // Exhaustiveness guard — if someone adds a new IntentName this
      // will force them to extend the dispatch table.
      const _exhaustive: never = req.intent;
      throw new Error(`unhandled intent: ${String(_exhaustive)}`);
    }
  }
}

/** `status` says what someone is doing now; only these two mean they are not on the team. */
function isEmployed(employee: { status?: string }): boolean {
  return employee.status !== 'fired' && employee.status !== 'archived';
}

/** Who chairs a meeting when nobody was chosen: the first active employee. */
export function meetingChair<E extends { status?: string }>(
  employees: readonly E[],
): E | undefined {
  return employees.find(isEmployed);
}

/**
 * Default-name placeholder for `hire_employee` dispatches that lack
 * an explicit name entity. Uses a short random suffix so a batch of
 * "hire a senior backend engineer" commands doesn't collide on title.
 */
function defaultEmployeeName(): string {
  return `New Hire ${nanoid(6)}`;
}
