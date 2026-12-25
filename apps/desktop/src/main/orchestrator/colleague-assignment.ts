/** Turns work one employee hands to another into a ticket with its own conversation. */

import type { EventType } from '@team-x/shared-types';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { findStaff } from '../services/staff.js';

import type { MaterializeColleagueAssignmentFn } from './built-in-tools.js';
import type { BuildOrchestratorOptions } from './contracts.js';

export type ColleagueAssignmentDeps = Pick<
  BuildOrchestratorOptions,
  'bus' | 'employeesRepo' | 'ticketsRepo' | 'threadsRepo' | 'messagesRepo' | 'now'
>;

export function createColleagueAssignment(
  deps: ColleagueAssignmentDeps,
): MaterializeColleagueAssignmentFn {
  const { bus, employeesRepo, ticketsRepo, threadsRepo, messagesRepo, now = Date.now } = deps;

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

    const ticketId = ticketsRepo.create({
      companyId: args.companyId,
      title: args.ticketTitle,
      description: `Delegated from ${sender.name} to ${recipient.name} via agent-to-agent chat.\n\n${args.message.trim()}`,
      priority: args.priority,
      assigneeId: recipient.id,
      reporterId: sender.id,
      reporterKind: 'employee',
      labelsJson: JSON.stringify(args.labels),
    });

    ticketsRepo.assign(ticketId, recipient.id);

    const ticket = ticketsRepo.getById(ticketId);
    if (!ticket || ticket.companyId !== args.companyId) {
      throw new Error(`created ticket "${ticketId}" could not be verified`);
    }

    let ticketThreadId = ticket.threadId;
    if (!ticketThreadId) {
      ticketThreadId = threadsRepo.create({
        companyId: args.companyId,
        kind: 'ticket',
        subject: ticket.title,
        createdBy: sender.id,
      });
      ticketsRepo.setThreadId(ticketId, ticketThreadId);
    }

    ensureThreadMember({ threadId: ticketThreadId, memberId: HUMAN_USER_ID, memberKind: 'user' });
    ensureThreadMember({ threadId: ticketThreadId, memberId: sender.id, memberKind: 'employee' });
    ensureThreadMember({
      threadId: ticketThreadId,
      memberId: recipient.id,
      memberKind: 'employee',
    });

    const materializedAt = now();
    const triggerMessageId = messagesRepo.append({
      threadId: ticketThreadId,
      authorId: sender.id,
      authorKind: 'employee',
      isAgentInitiated: true,
      content: `Delegated by ${sender.name}: **${ticket.title}**\n\n${args.message.trim()}\n\nBegin work from this ticket. Reply with your assessment, concrete next action, blockers, and expected handoff.`,
    });
    threadsRepo.updateLastMessageAt(ticketThreadId, materializedAt);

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
