/** Turns a schedule entry whose time has come into work for the person it is assigned to. */

import { HUMAN_USER_ID } from '../db/human-user.js';
import type { AgentWakeupRequestRow } from '../db/repos/agent-wakeup-requests.js';
import type { ScheduleItemRow } from '../db/repos/schedule-items.js';
import type { TicketsRepo } from '../db/repos/tickets.js';
import { type StartTurnDeps, startTurn } from '../orchestrator/start-turn.js';
import { describeScheduledWork } from '../orchestrator/turn-instruction.js';
import { openDirectThread } from '../services/direct-thread.js';

import type { Repositories } from './repositories.js';

export interface ScheduledWorkDeps
  extends Omit<StartTurnDeps, 'messagesRepo'>,
    Pick<
      Repositories,
      'scheduleItemsRepo' | 'threadsRepo' | 'messagesRepo' | 'turnRequestsRepo' | 'runInTransaction'
    > {
  bus: NonNullable<StartTurnDeps['bus']>;
  ticketsRepo: Pick<TicketsRepo, 'getById' | 'wasRemoved'>;
}

export type ScheduledWakeup = Pick<AgentWakeupRequestRow, 'id' | 'agentId' | 'triggerId'>;

/**
 * `onStored` writes down that the wakeup is done. It is stored together with what
 * the wakeup asks for: one that is tried again has then asked for nothing yet, and
 * one that has asked is never tried again.
 */
export function startScheduledWork(
  deps: ScheduledWorkDeps,
  wakeup: ScheduledWakeup,
  onStored: () => void,
): void {
  const { scheduleItemsRepo, threadsRepo, messagesRepo, turnRequestsRepo, bus } = deps;
  const employeeId = wakeup.agentId;
  const item = wakeup.triggerId ? scheduleItemsRepo.getById(wakeup.triggerId) : null;
  // Done, cancelled, deleted or given to somebody else since the wakeup was planned.
  // Or planned anew: another wakeup then asks for it, and this one should be gone.
  const isReplaced = item?.wakeupRequestId != null && item.wakeupRequestId !== wakeup.id;
  if (item?.status !== 'scheduled' || item.assigneeId !== employeeId || isReplaced) {
    onStored();
    return;
  }

  const { companyId } = item;
  const threadId =
    findTicketThread(deps, item, employeeId) ?? openDirectThread(deps, { companyId, employeeId });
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
    threadsRepo.updateLastMessageAt(threadId, Date.now());
    onStored();
    return asked;
  });
  // The wakeup is done by now, so nothing below may make it look as if it had failed.
  try {
    bus.emit({
      type: 'message.persisted',
      companyId,
      actorId: HUMAN_USER_ID,
      actorKind: 'user',
      payload: { threadId, messageId: request.messageId },
    });
  } catch (err) {
    console.error(`[schedule] a message could not be announced for thread=${threadId}:`, err);
  }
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
