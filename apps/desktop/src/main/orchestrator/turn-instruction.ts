/**
 * The words that ask for work which is recorded somewhere else: a ticket or a
 * schedule entry. They are written when the work is asked for, and a turn may wait
 * for a long time after that. So they are written anew when it starts: an employee
 * must not do what the person has corrected in the meantime.
 */

import type { MessageRow } from '../db/repos/messages.js';
import type { TurnSource } from '../db/repos/turn-requests.js';

import type { BuildOrchestratorOptions } from './contracts.js';
import type { TurnTask } from './run-turn.js';
import { describeObjective } from './turn-context.js';

interface Described {
  title: string;
  description: string;
}

export const describeTicket = ({ title, description }: Described): string =>
  `**Ticket: ${title}**\n\n${description || '(no description)'}`;

export const describeScheduledWork = ({ title, description }: Described): string =>
  [`Scheduled for now: **${title}**`, description.trim(), 'Please start on this now.']
    .filter(Boolean)
    .join('\n\n');

export const describeScannedTicket = (id: string, { title, description }: Described): string =>
  [
    `Work on ticket ${id}: ${title}`,
    description.trim() || 'The ticket has no description.',
    'Review these requirements and propose an implementation approach. Coordinate with other employees as needed using the send_message_to_colleague tool.',
  ].join('\n\n');

/** What a ticket says that one employee made for another out of a message. */
export const describeHandedOverMessage = (from: string, to: string, message: string): string =>
  `Delegated from ${from} to ${to} via agent-to-agent chat.\n\n${message.trim()}`;

/** The first line of the above. In the request it would repeat who delegates. */
const HANDED_OVER_BY = /^Delegated from .+ via agent-to-agent chat\.\s*/;

export const describeDelegation = (by: string, { title, description }: Described): string =>
  [
    `Delegated by ${by}: **${title}**`,
    description.replace(HANDED_OVER_BY, '').trim() || '(no description)',
    'Begin work from this ticket. Reply with your assessment, concrete next action, blockers, and expected handoff.',
  ].join('\n\n');

export type InstructionDeps = Pick<
  BuildOrchestratorOptions,
  | 'bus'
  | 'messagesRepo'
  | 'employeesRepo'
  | 'threadsRepo'
  | 'ticketsRepo'
  | 'scheduleItemsRepo'
  | 'runCheckpointService'
  | 'runInTransaction'
>;

interface Instruction {
  message: MessageRow;
  source: TurnSource;
}

/** Makes a function that brings what a turn is asked up to date. It returns whether that said something else. */
export function createInstructionUpdate(deps: InstructionDeps): (task: TurnTask) => boolean {
  const { bus, messagesRepo, employeesRepo, threadsRepo, ticketsRepo, scheduleItemsRepo } = deps;
  const { runCheckpointService, runInTransaction } = deps;

  /** Null when no record says what the message should. */
  function wordsFor({ source, message: { authorId } }: Instruction): string | null {
    if (source.kind === 'schedule') {
      const item = scheduleItemsRepo?.getById(source.scheduleItemId);
      return item ? describeScheduledWork(item) : null;
    }
    const ticket = ticketsRepo?.getById(source.ticketId);
    if (!ticket) return null;
    switch (source.kind) {
      case 'work-scan':
        return describeScannedTicket(ticket.id, ticket);
      case 'assignment':
      case 'reassignment':
        return describeTicket(ticket);
      case 'delegation':
        return describeDelegation(employeesRepo.getById(authorId)?.name ?? authorId, ticket);
    }
  }

  /** What says what to do: the request itself, and the ticket that its conversation is about. */
  function listInstructions({ threadId, messageId, source }: TurnTask): Instruction[] {
    const rows = messagesRepo.listByThread(threadId);
    const found: Instruction[] = [];
    // Of a reassignment, the request only says who has the ticket now.
    const request = rows.find(({ id }) => id === messageId);
    if (request && source && source.kind !== 'reassignment') {
      found.push({ message: request, source });
    }
    const ticket = ticketsRepo?.getByThreadId(threadId);
    const opening = ticket && ticketsRepo?.getOpening(ticket.id);
    const message = rows.find(({ id }) => id === opening?.messageId);
    if (!opening || !message || message === request) return found;
    // What an employee has answered stays as they read it.
    const isAnswered = rows.some(
      (row) => row.authorKind === 'employee' && row !== message && row.content.trim().length > 0,
    );
    const { kind, ticketId } = opening;
    if (!isAnswered) found.push({ message, source: { kind, ticketId } });
    return found;
  }

  function update(threadId: string, instruction: Instruction): boolean {
    const words = wordsFor(instruction);
    if (words === null || words === instruction.message.content) return false;
    const { id: messageId, content, createdAt } = instruction.message;
    const companyId = threadsRepo.getById(threadId)?.companyId;
    runInTransaction(() => {
      messagesRepo.updateContent(messageId, words);
      if (!companyId) return;
      // A turn that waited for an approval left word of what it was asked, for the next one to read.
      runCheckpointService?.reviseApprovalCheckpoints({
        companyId,
        threadId,
        since: createdAt,
        from: describeObjective(content),
        to: describeObjective(words),
      });
    });
    if (!companyId) return true;
    try {
      bus.emit({
        type: 'message.persisted',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: { threadId, messageId },
      });
    } catch (err) {
      console.error('[orchestrator] a corrected request could not be announced:', err);
    }
    return true;
  }

  return (task) =>
    listInstructions(task)
      .map((instruction) => update(task.threadId, instruction))
      .includes(true);
}
