/**
 * What the rest of the app hears when a ticket is finished or taken up again. A
 * board drag, a button, a new assignee and a review all end here, so each of
 * them leaves the same trace.
 */

import type { TicketClosedPayload, TicketReopenedPayload } from '@team-x/shared-types';

import { HUMAN_USER_ID } from '../db/human-user.js';
import type { EmployeesRepo } from '../db/repos/employees.js';
import type { AppendMessageInput } from '../db/repos/messages.js';
import type { TicketRow } from '../db/repos/tickets.js';

export interface TicketAnnouncerDeps {
  ticketsRepo: { getById(id: string): TicketRow | null };
  employeesRepo: Pick<EmployeesRepo, 'getById'>;
  messagesRepo: { append(input: AppendMessageInput): string };
  emit(type: 'ticket.closed', payload: TicketClosedPayload): void;
  emit(type: 'ticket.reopened', payload: TicketReopenedPayload): void;
}

/** Call it once the new status is stored, with the row as it was before. */
export function announceTicketStatus(deps: TicketAnnouncerDeps, before: TicketRow): void {
  const after = deps.ticketsRepo.getById(before.id);
  if (!after) return;

  const wasDone = before.status === 'done';
  const isDone = after.status === 'done';
  const ids = { ticketId: before.id, companyId: before.companyId };
  if (isDone && !wasDone) {
    deps.emit('ticket.closed', { ...ids, closedAt: after.closedAt ?? Date.now() });
  }
  if (!wasDone || isDone) return;

  // A finished ticket keeps the name of somebody who left. An open one cannot be theirs.
  if (before.assigneeId && !after.assigneeId && after.threadId) {
    const name = deps.employeesRepo.getById(before.assigneeId)?.name ?? 'The assignee';
    deps.messagesRepo.append({
      threadId: after.threadId,
      authorId: HUMAN_USER_ID,
      authorKind: 'system',
      content: `${name} no longer works here, so this ticket has no assignee.`,
    });
  }
  deps.emit('ticket.reopened', { ...ids, reopenedAt: Date.now() });
}
