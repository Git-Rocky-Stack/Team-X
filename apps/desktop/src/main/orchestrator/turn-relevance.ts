/** Whether anybody still wants a turn that was asked for some time ago. */

import type { BuildOrchestratorOptions } from './contracts.js';
import type { TurnTask } from './run-turn.js';

export type TurnRelevanceDeps = Pick<
  BuildOrchestratorOptions,
  'messagesRepo' | 'ticketsRepo' | 'scheduleItemsRepo'
>;

export function createTurnRelevance(deps: TurnRelevanceDeps): (task: TurnTask) => boolean {
  const { messagesRepo, ticketsRepo, scheduleItemsRepo } = deps;

  /**
   * Whether the ticket was closed after this was asked, so that there is nothing
   * left to do. A question about a ticket that was closed before wants its answer.
   */
  function isDone({ threadId, messageId }: TurnTask): boolean {
    const ticket = ticketsRepo?.getByThreadId(threadId);
    if (ticket?.status !== 'done') return false;
    const asked = messagesRepo.listByThread(threadId).find((row) => row.id === messageId);
    return asked !== undefined && Number(ticket.closedAt) >= asked.createdAt;
  }

  /** Whether what the turn is for still stands as it did when it was asked for. */
  function isCalledOff({ source, employeeId }: TurnTask): boolean {
    switch (source?.kind) {
      case undefined:
        return false;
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
        // A scan looks for work that nobody has.
        const ticket = ticketsRepo?.getById(source.ticketId);
        if (ticket?.status !== 'open' || ticket.assigneeId !== null) return true;
        return ticketsRepo?.wasRemoved(source.ticketId, employeeId) === true;
      }
    }
  }

  return (task) => !isDone(task) && !isCalledOff(task);
}
