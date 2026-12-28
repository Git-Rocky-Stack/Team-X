/** Turns work one employee hands to another into a ticket with its own conversation. */

import type { EventType } from '@team-x/shared-types';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { findStaff } from '../services/staff.js';

import type { MaterializeColleagueAssignmentFn } from './built-in-tools.js';
import type { BuildOrchestratorOptions } from './contracts.js';
import { describeDelegation, describeHandedOverMessage } from './turn-instruction.js';

export type ColleagueAssignmentDeps = Pick<
  BuildOrchestratorOptions,
  | 'bus'
  | 'employeesRepo'
  | 'ticketsRepo'
  | 'threadsRepo'
  | 'messagesRepo'
  | 'turnRequestsRepo'
  | 'runInTransaction'
  | 'now'
>;

export function createColleagueAssignment(
  deps: ColleagueAssignmentDeps,
): MaterializeColleagueAssignmentFn {
  const { bus, employeesRepo, ticketsRepo, threadsRepo, messagesRepo, now = Date.now } = deps;
  const { turnRequestsRepo, runInTransaction } = deps;

  /** The ticket is stored by now, so a listener that fails must not undo the hand-over. */
  function announce(type: EventType, companyId: string, senderId: string, payload: object): void {
    try {
      bus.emit({ type, companyId, actorId: senderId, actorKind: 'employee', payload });
    } catch (err) {
      console.error(`[orchestrator] ${type} could not be announced:`, err);
    }
  }

  function ensureThreadMember(args: {
    threadId: string;
    memberId: string;
    memberKind: 'user' | 'employee';
  }): void {
    const alreadyMember = threadsRepo
      .listMembers(args.threadId)
      .some((member) => member.memberId === args.memberId && member.memberKind === args.memberKind);
    if (alreadyMember) return;
    threadsRepo.addMember({
      threadId: args.threadId,
      memberId: args.memberId,
      memberKind: args.memberKind,
    });
  }

  return async function materializeColleagueAssignment(args) {
    if (!ticketsRepo) return null;

    const sender = findStaff(employeesRepo, args.senderEmployeeId);
    const recipient = findStaff(employeesRepo, args.recipientEmployeeId);
    if (!sender || sender.companyId !== args.companyId) {
      throw new Error(`sender "${args.senderEmployeeId}" is not available in this company`);
    }
    if (!recipient || recipient.companyId !== args.companyId) {
      throw new Error(`recipient "${args.recipientEmployeeId}" is not available in this company`);
    }

    const materializedAt = now();
    // The ticket and the request to work on it, or neither: it must not look handed over when it is not.
    const { ticketId, ticket, ticketThreadId, triggerMessageId } = runInTransaction(() => {
      const id = ticketsRepo.create({
        companyId: args.companyId,
        title: args.ticketTitle,
        description: describeHandedOverMessage(sender.name, recipient.name, args.message),
        priority: args.priority,
        assigneeId: recipient.id,
        reporterId: sender.id,
        reporterKind: 'employee',
        labelsJson: JSON.stringify(args.labels),
      });
      ticketsRepo.assign(id, recipient.id);

      const created = ticketsRepo.getById(id);
      if (!created || created.companyId !== args.companyId) {
        throw new Error(`created ticket "${id}" could not be verified`);
      }

      let threadId = created.threadId;
      if (!threadId) {
        threadId = threadsRepo.create({
          companyId: args.companyId,
          kind: 'ticket',
          subject: created.title,
          createdBy: sender.id,
        });
        ticketsRepo.setThreadId(id, threadId);
      }
      ensureThreadMember({ threadId, memberId: HUMAN_USER_ID, memberKind: 'user' });
      ensureThreadMember({ threadId, memberId: sender.id, memberKind: 'employee' });
      ensureThreadMember({ threadId, memberId: recipient.id, memberKind: 'employee' });

      const messageId = messagesRepo.append({
        threadId,
        authorId: sender.id,
        authorKind: 'employee',
        isAgentInitiated: true,
        content: describeDelegation(sender.name, created),
      });
      ticketsRepo.recordOpening({ ticketId: id, messageId, kind: 'delegation' });
      threadsRepo.updateLastMessageAt(threadId, materializedAt);
      turnRequestsRepo.add({
        kind: 'agent-reply',
        threadId,
        employeeId: recipient.id,
        messageId,
        source: { kind: 'delegation', ticketId: id },
      });
      return {
        ticketId: id,
        ticket: created,
        ticketThreadId: threadId,
        triggerMessageId: messageId,
      };
    });

    announce('ticket.created', args.companyId, sender.id, {
      ticketId,
      companyId: args.companyId,
      title: ticket.title,
      assigneeId: recipient.id,
      createdAt: materializedAt,
    });
    announce('ticket.assigned', args.companyId, sender.id, {
      ticketId,
      companyId: args.companyId,
      assigneeId: recipient.id,
      previousAssigneeId: null,
      threadId: ticketThreadId,
      assignedAt: materializedAt,
    });
    announce('task.delegated', args.companyId, sender.id, {
      ticketId,
      planId: `agent-message:${args.dmMessageId}`,
      assigneeId: recipient.id,
      assigneeName: recipient.name,
      parentProjectId: null,
      threadId: ticketThreadId,
      sourceThreadId: args.dmThreadId,
      sourceMessageId: args.dmMessageId,
      executionQueued: true,
      fallbackUsed: false,
      attemptCount: 1,
    });

    return { ticketId, ticketThreadId, triggerMessageId };
  };
}
