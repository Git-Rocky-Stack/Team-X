/** Whether anybody still wants a turn that was asked for some time ago. */

import type { BuildOrchestratorOptions, CalledOff } from './contracts.js';
import type { TurnTask } from './run-turn.js';

export type TurnRelevanceDeps = Pick<
  BuildOrchestratorOptions,
  'messagesRepo' | 'ticketsRepo' | 'scheduleItemsRepo' | 'isProactiveEnabled'
>;

export function createTurnRelevance(deps: TurnRelevanceDeps): (task: TurnTask) => boolean {
  const { messagesRepo, ticketsRepo, scheduleItemsRepo, isProactiveEnabled } = deps;

  /**
   * Whether the ticket was closed after this was asked, so that there is nothing
   * left to do. A question about a ticket that was closed before wants its answer.
   */
  function isDone({ threadId, messageId, source }: TurnTask): boolean {
    const linkedId =
      source?.kind === 'schedule' && scheduleItemsRepo?.getById(source.scheduleItemId)?.ticketId;
    const linked = linkedId ? ticketsRepo?.getById(linkedId) : null;
    const ticket = linked ?? ticketsRepo?.getByThreadId(threadId);
    if (ticket?.status !== 'done') return false;
    const asked = messagesRepo.listByThread(threadId).find((row) => row.id === messageId);
    return asked !== undefined && Number(ticket.closedAt) >= asked.createdAt;
  }

  /** Whether somebody took them off the ticket that this conversation is about. */
  function isRemoved({ threadId, employeeId }: TurnTask): boolean {
    const ticket = ticketsRepo?.getByThreadId(threadId);
    return ticket ? ticketsRepo?.wasRemoved(ticket.id, employeeId) === true : false;
  }

  /** Whether what the turn is for still stands as it did when it was asked for. */
  function isCalledOff({ source, employeeId }: TurnTask): boolean {
    if (!source) return false;
    switch (source.kind) {
      case 'schedule': {
        if (!scheduleItemsRepo) return false;
        const item = scheduleItemsRepo.getById(source.scheduleItemId);
        return (
          item?.status !== 'scheduled' ||
          item.assigneeId !== employeeId ||
          item.startsAt !== source.startsAt
        );
      }
      case 'work-scan': {
        // A scan looks for work that nobody has, in a workspace that wants it to.
        const ticket = ticketsRepo?.getById(source.ticketId);
        if (ticket?.status !== 'open' || ticket.assigneeId !== null) return true;
        if (isProactiveEnabled?.(ticket.companyId) === false) return true;
        return ticketsRepo?.wasRemoved(source.ticketId, employeeId) === true;
      }
      default:
        // Given to somebody else since, it is theirs to do.
        if (!ticketsRepo) return false;
        return ticketsRepo.getById(source.ticketId)?.assigneeId !== employeeId;
    }
  }

  return (task) => !isDone(task) && !isRemoved(task) && !isCalledOff(task);
}

/**
 * Whether a turn is one of those that a person has just called off. `scheduledFor` is the
 * ticket that scheduled work is for: it can wait in a direct chat as well.
 */
export function isCalledOffBy(
  what: CalledOff,
  { source, ...task }: TurnTask,
  scheduledFor: string | null,
): boolean {
  if ('scheduleItemId' in what) {
    return source?.kind === 'schedule' && source.scheduleItemId === what.scheduleItemId;
  }
  if ('assignedTicketId' in what) {
    if (!source || source.kind === 'schedule' || source.kind === 'work-scan') return false;
    return source.ticketId === what.assignedTicketId;
  }
  if ('finishedTicket' in what) {
    const { id, threadId } = what.finishedTicket;
    const ticketId = source?.kind === 'schedule' ? scheduledFor : source?.ticketId;
    return ticketId === id || task.threadId === threadId;
  }
  return task.threadId === what.threadId && task.employeeId === what.employeeId;
}
