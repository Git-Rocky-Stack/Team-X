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

interface Described {
  title: string;
  description: string;
}

/** The renderer knows the first message of a ticket by this too. */
const TICKET_OPENING = '**Ticket: ';

export const describeTicket = ({ title, description }: Described): string =>
  `${TICKET_OPENING}${title}**\n\n${description || '(no description)'}`;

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
  'bus' | 'messagesRepo' | 'employeesRepo' | 'threadsRepo' | 'ticketsRepo' | 'scheduleItemsRepo'
>;

/** Makes a function that brings what a turn is asked up to date. It returns whether that said something else. */
export function createInstructionUpdate(deps: InstructionDeps): (task: TurnTask) => boolean {
  const { bus, messagesRepo, employeesRepo, threadsRepo, ticketsRepo, scheduleItemsRepo } = deps;

  /** Null when no record says what the message should. */
  function wordsFor(source: TurnSource, authorId: string): string | null {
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

  /** The message that says what to do. What an employee has answered stays as they read it. */
  function findInstruction({ threadId, messageId, source }: TurnTask): MessageRow | undefined {
    const rows = messagesRepo.listByThread(threadId);
    if (source?.kind !== 'reassignment') return rows.find(({ id }) => id === messageId);
    // This one only says who has the ticket now. What to do is what it began with.
    const [first] = rows;
    const isAnswered = rows.some(({ authorKind }) => authorKind === 'employee');
    return !isAnswered && first?.content.startsWith(TICKET_OPENING) ? first : undefined;
  }

  return (task) => {
    const { threadId, source } = task;
    const message = source && findInstruction(task);
    const words = message ? wordsFor(source, message.authorId) : null;
    if (!message || words === null || words === message.content) return false;
    const messageId = message.id;
    messagesRepo.updateContent(messageId, words);
    const companyId = threadsRepo.getById(threadId)?.companyId;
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
  };
}
