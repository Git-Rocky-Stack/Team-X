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

/**
 * Makes a function that brings up to date what waiting turns of one conversation are
 * asked. It returns whether any of that said something else.
 */
export function createInstructionUpdate(
  deps: InstructionDeps,
): (threadId: string, tasks: readonly TurnTask[]) => boolean {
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

  /** The requests that a record stands behind. Most messages are only what somebody wrote. */
  function listRequests(tasks: readonly TurnTask[]): Instruction[] {
    return tasks.flatMap(({ messageId, source }) => {
      // Of a reassignment, the request only says who has the ticket now.
      if (!source || source.kind === 'reassignment') return [];
      const message = messagesRepo.getById(messageId);
      return message ? [{ message, source }] : [];
    });
  }

  /** The ticket that the conversation is about, as it was first given to somebody. */
  function findOpening(threadId: string): Instruction | null {
    const ticket = ticketsRepo?.getByThreadId(threadId);
    const opening = ticket && ticketsRepo?.getOpening(ticket.id);
    const message = opening && messagesRepo.getById(opening.messageId);
    if (!message) return null;
    return { message, source: { kind: opening.kind, ticketId: opening.ticketId } };
  }

  /** Whether an employee has said something about it. It then stays as they read it. */
  const isAnswered = ({ threadId, id }: MessageRow) =>
    messagesRepo
      .listByThread(threadId)
      .some(
        (row) => row.authorKind === 'employee' && row.id !== id && row.content.trim().length > 0,
      );

  /** Null when the message says it already. */
  function findCorrection(instruction: Instruction): string | null {
    const words = wordsFor(instruction);
    return words === instruction.message.content ? null : words;
  }

  function correct({ id: messageId, threadId, content }: MessageRow, words: string): void {
    const companyId = threadsRepo.getById(threadId)?.companyId;
    runInTransaction(() => {
      messagesRepo.updateContent(messageId, words);
      // A turn that waited for an approval left word of what it was asked.
      runCheckpointService?.reviseApprovalCheckpoints({
        messageId,
        from: describeObjective(content),
        to: describeObjective(words),
      });
    });
    if (!companyId) return;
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
  }

  return (threadId, tasks) => {
    const outdated = new Map<string, { message: MessageRow; words: string }>();
    for (const request of listRequests(tasks)) {
      const words = findCorrection(request);
      if (words !== null) outdated.set(request.message.id, { message: request.message, words });
    }
    const opening = findOpening(threadId);
    const words = opening && findCorrection(opening);
    if (opening && words !== null && !outdated.has(opening.message.id)) {
      // Only now, because it takes the whole conversation to tell.
      const { message } = opening;
      if (!isAnswered(message)) outdated.set(message.id, { message, words });
    }
    for (const { message, words } of outdated.values()) correct(message, words);
    return outdated.size > 0;
  };
}
