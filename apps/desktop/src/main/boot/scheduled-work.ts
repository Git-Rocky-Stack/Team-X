/** Turns a schedule entry whose time has come into work for the person it is assigned to. */

import { HUMAN_USER_ID } from '../db/human-user.js';
import type { AgentWakeupRequestRow } from '../db/repos/agent-wakeup-requests.js';
import type { ScheduleItemRow } from '../db/repos/schedule-items.js';
import type { TicketsRepo } from '../db/repos/tickets.js';
import { openDirectThread } from '../services/direct-thread.js';

import type { Repositories } from './repositories.js';
import { type StartTurnDeps, startTurn } from './start-turn.js';

export interface ScheduledWorkDeps
  extends StartTurnDeps,
    Pick<
      Repositories,
      'scheduleItemsRepo' | 'threadsRepo' | 'messagesRepo' | 'turnRequestsRepo' | 'runInTransaction'
    > {
  ticketsRepo: Pick<TicketsRepo, 'getById' | 'wasRemoved'>;
}

export type ScheduledWakeup = Pick<AgentWakeupRequestRow, 'agentId' | 'triggerId'>;

export function startScheduledWork(deps: ScheduledWorkDeps, wakeup: ScheduledWakeup): void {
  const { scheduleItemsRepo, threadsRepo, messagesRepo, turnRequestsRepo, bus } = deps;
  const employeeId = wakeup.agentId;
  const item = wakeup.triggerId ? scheduleItemsRepo.getById(wakeup.triggerId) : null;
  // Done, cancelled, deleted or given to somebody else since the wakeup was planned.
  if (item?.status !== 'scheduled' || item.assigneeId !== employeeId) return;

  const { companyId } = item;
  const threadId =
    findTicketThread(deps, item, employeeId) ?? openDirectThread(deps, { companyId, employeeId });
  // Together, so that a wakeup which fails here and is tried again asks once.
  const request = deps.runInTransaction(() => {
    const messageId = messagesRepo.append({
      threadId,
      authorId: HUMAN_USER_ID,
      authorKind: 'user',
      content: describeScheduledWork(item),
    });
    const asked = {
      kind: 'chat' as const,
      threadId,
      employeeId,
      messageId,
      source: {
        kind: 'schedule' as const,
        scheduleItemId: item.id,
        startsAt: item.startsAt,
      },
    };
    turnRequestsRepo.add(asked);
    return asked;
  });
  threadsRepo.updateLastMessageAt(threadId, Date.now());
  bus.emit({
    type: 'message.persisted',
    companyId,
    actorId: HUMAN_USER_ID,
    actorKind: 'user',
    payload: { threadId, messageId: request.messageId },
  });
  startTurn(deps, { companyId, ...request });
}

function findTicketThread(
  { ticketsRepo, threadsRepo }: ScheduledWorkDeps,
  item: ScheduleItemRow,
  employeeId: string,
): string | null {
  const ticket = item.ticketId ? ticketsRepo.getById(item.ticketId) : null;
  // Somebody who was taken off the ticket still has this to do, but not in its conversation.
  if (!ticket?.threadId || ticketsRepo.wasRemoved(ticket.id, employeeId)) return null;
  const { threadId } = ticket;
  const isMember = threadsRepo
    .listMembers(threadId)
    .some(({ memberId }) => memberId === employeeId);
  if (!isMember) threadsRepo.addMember({ threadId, memberId: employeeId, memberKind: 'employee' });
  return threadId;
}

function describeScheduledWork({ title, description }: ScheduleItemRow): string {
  const details = description.trim();
  return [`Scheduled for now: **${title}**`, details, 'Please start on this now.']
    .filter(Boolean)
    .join('\n\n');
}
