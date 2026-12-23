/**
 * Recovers the work a previous session left in its queue: messages to an
 * employee, and tickets, that nobody has answered yet.
 */

import { HUMAN_USER_ID } from '../db/human-user.js';
import type { MessageRow } from '../db/repos/messages.js';
import { findStaff } from '../services/staff.js';

import type { GovernanceServices } from './governance-services.js';
import type { Repositories } from './repositories.js';
import { type StartTurnDeps, startTurn } from './start-turn.js';

export interface UnansweredWorkDeps
  extends StartTurnDeps,
    Pick<Repositories, 'companiesRepo' | 'threadsRepo' | 'messagesRepo' | 'employeesRepo'>,
    Pick<GovernanceServices, 'ticketsRepo'> {}

/** The message that still waits for this employee, or null when nothing does. */
function findUnanswered(
  kind: 'dm' | 'ticket',
  employeeId: string,
  rows: readonly MessageRow[],
): MessageRow | null {
  const latest = rows.at(-1);
  if (!latest || latest.content.trim().length === 0 || latest.authorId === employeeId) return null;
  if (latest.authorKind === 'user' && latest.authorId === HUMAN_USER_ID) return latest;
  // On a ticket several people may write without asking the assignee, so another
  // author counts only while the assignee has not started.
  const hasStarted = rows.some((row) => row.authorId === employeeId);
  return kind === 'ticket' && !hasStarted ? latest : null;
}

export function recoverUnansweredWork(deps: UnansweredWorkDeps): void {
  const { companiesRepo, threadsRepo, messagesRepo, employeesRepo, ticketsRepo } = deps;

  function findDmPartner(threadId: string): string | null {
    const members = threadsRepo.listMembers(threadId);
    const hasHuman = members.some(
      (member) => member.memberKind === 'user' && member.memberId === HUMAN_USER_ID,
    );
    if (!hasHuman) return null;
    return members.find((member) => member.memberKind === 'employee')?.memberId ?? null;
  }

  function findTicketAssignee(threadId: string): string | null {
    const ticket = ticketsRepo.getByThreadId(threadId);
    return ticket && ticket.status !== 'done' ? ticket.assigneeId : null;
  }

  for (const company of companiesRepo.list()) {
    if (company.status === 'archived') continue;
    for (const { id: threadId, kind } of threadsRepo.listByCompany(company.id)) {
      if (kind !== 'dm' && kind !== 'ticket') continue;
      const employeeId = kind === 'dm' ? findDmPartner(threadId) : findTicketAssignee(threadId);
      const employee = employeeId ? findStaff(employeesRepo, employeeId) : null;
      // A system employee's thread is the record of a command, which has its own service.
      if (!employee || employee.isSystem || employee.companyId !== company.id) continue;
      const message = findUnanswered(kind, employee.id, messagesRepo.listByThread(threadId));
      if (!message) continue;
      startTurn(deps, {
        companyId: company.id,
        employeeId: employee.id,
        threadId,
        messageId: message.id,
      });
    }
  }
}
