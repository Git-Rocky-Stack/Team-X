/**
 * IPC handlers — Tickets and ticket attachments.
 * Split from handlers.ts by bounded context (audit 2026-10-07 P1-7).
 */
import type {
  ChatMessage,
  CreateTicketRequest,
  Employee,
  TicketStatus,
  UpdateTicketRequest,
} from '@team-x/shared-types';

import type { EmployeeRow } from '../../db/repos/employees.js';
import { describeTicket } from '../../orchestrator/turn-instruction.js';

import {
  optionalChoice,
  optionalId,
  optionalJsonTextList,
  optionalNumber,
  optionalText,
  optionalTime,
  optionalTitle,
} from './arguments.js';
import type { HandlerContext, TicketQuestion } from './context.js';
import type { IpcHandlers } from './contract.js';
import { HUMAN_USER_ID } from './deps.js';
import {
  WORK_PRIORITIES,
  assertEmployed,
  rowToChatMessage,
  rowToEmployee,
  rowToTicket,
} from './mappers.js';

export type TicketsHandlers = Pick<
  IpcHandlers,
  | 'ticketsCreate'
  | 'ticketsUpdate'
  | 'ticketsAssign'
  | 'ticketsAddParticipant'
  | 'ticketsRemoveParticipant'
  | 'ticketsClose'
  | 'ticketsReopen'
  | 'ticketsAddComment'
  | 'ticketsList'
  | 'ticketsGet'
>;

const TICKET_STATUSES: readonly TicketStatus[] = ['open', 'in-progress', 'blocked', 'done'];

/** What `tickets.update` can change. The assignee has a channel of its own. */
const PATCHABLE_TICKET_KEYS = ['title', 'description', 'status', 'priority'] as const;

/** The optional fields that creating and updating a ticket share, checked. */
function readTicketFields(req: CreateTicketRequest | UpdateTicketRequest, channel: string) {
  return {
    description: optionalText(req.description, channel, 'description'),
    priority: optionalChoice(req.priority, WORK_PRIORITIES, channel, 'priority'),
    labelsJson: optionalJsonTextList(req.labelsJson, channel, 'labelsJson'),
    slaHours: optionalNumber(req.slaHours, channel, 'slaHours'),
    dueAt: optionalTime(req.dueAt, channel, 'dueAt'),
  };
}

export function createTicketsHandlers(ctx: HandlerContext): TicketsHandlers {
  const {
    employeesRepo,
    threadsRepo,
    messagesRepo,
    ticketsRepo,
    orchestrator,
    emitUserAuditEvent,
    announceStatus,
    ensureTicketThread,
    ensureTicketMember,
    validateTicketParticipant,
    validateLinks,
    listTicketParticipantRows,
    listAnswering,
    askOnTicket,
    listWaitingScheduledWork,
    attachWakeupIfNeeded,
    runInTransaction,
  } = ctx;

  /** Gives a ticket to somebody. Its conversation begins with the ticket itself, or a note goes there. */
  function handOver(ticketId: string, employee: EmployeeRow): TicketQuestion {
    ticketsRepo.assign(ticketId, employee.id);
    const ticket = ticketsRepo.getById(ticketId);
    if (!ticket) throw new Error(`[ipc] tickets: ticket not found: ${ticketId}`);
    const isNew = ticket.threadId === null;
    return {
      threadId: ensureTicketThread(ticket),
      message: isNew
        ? { authorKind: 'user', content: describeTicket(ticket) }
        : {
            authorKind: 'system',
            content: `Ticket reassigned to ${employee.name} (${employee.title}).`,
          },
      employeeIds: [employee.id],
      source: { kind: isNew ? 'assignment' : 'reassignment', ticketId },
    };
  }

  return {
    // -----------------------------------------------------------------------
    // Ticket management handlers (Phase 2 — M12)
    // -----------------------------------------------------------------------

    async ticketsCreate(req) {
      if (typeof req.companyId !== 'string' || req.companyId.length === 0) {
        throw new Error('[ipc] tickets.create: companyId is required');
      }
      if (typeof req.title !== 'string' || req.title.trim().length === 0) {
        throw new Error('[ipc] tickets.create: title is required');
      }

      const title = req.title.trim();
      const fields = readTicketFields(req, 'tickets.create');
      const assigneeId = optionalId(req.assigneeId, 'tickets.create', 'assigneeId') ?? null;
      validateLinks(req.companyId, { employeeId: assigneeId }, 'tickets.create');
      const assignee = assigneeId ? employeesRepo.getById(assigneeId) : null;
      const createTicket = () =>
        ticketsRepo.create({
          companyId: req.companyId,
          title,
          description: fields.description ?? '',
          priority: fields.priority ?? 'medium',
          assigneeId,
          reporterId: HUMAN_USER_ID,
          reporterKind: 'user',
          labelsJson: fields.labelsJson ?? '[]',
          slaHours: fields.slaHours ?? null,
          dueAt: fields.dueAt ?? null,
        });

      let ticketId = '';
      const asked =
        assignee &&
        askOnTicket(req.companyId, () => {
          ticketId = createTicket();
          return handOver(ticketId, assignee);
        });
      if (!asked) ticketId = createTicket();

      // An assignee named here gets a ticket.assigned event of its own.
      emitUserAuditEvent('ticket.created', req.companyId, {
        ticketId,
        companyId: req.companyId,
        title,
        assigneeId,
        createdAt: Date.now(),
      });
      if (asked) {
        emitUserAuditEvent('ticket.assigned', req.companyId, {
          ticketId,
          companyId: req.companyId,
          assigneeId,
          previousAssigneeId: null,
          threadId: asked.threadId,
          assignedAt: Date.now(),
        });
        asked.start();
      }

      return { ticketId };
    },

    async ticketsUpdate(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.update: ticketId is required');
      }
      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.update: ticket not found: ${req.ticketId}`);
      }

      const status = optionalChoice(req.status, TICKET_STATUSES, 'tickets.update', 'status');
      const wasDone = ticket.status === 'done';
      const isDone = (status ?? ticket.status) === 'done';
      const from = ticket.priority;
      ticketsRepo.update(req.ticketId, {
        ...readTicketFields(req, 'tickets.update'),
        title: optionalTitle(req.title, 'tickets.update', 'title'),
        status,
      });

      // Finishing or reopening a ticket is an event of its own, however it was done.
      const turned = wasDone !== isDone;
      const patchedKeys = PATCHABLE_TICKET_KEYS.filter(
        (key) => req[key] !== undefined && !(turned && key === 'status'),
      );
      const { ticketId } = req;
      const { companyId } = ticket;
      if (!turned || patchedKeys.length > 0) {
        const to = ticketsRepo.getById(ticketId)?.priority ?? from;
        emitUserAuditEvent('ticket.updated', companyId, {
          ticketId,
          companyId,
          patchedKeys,
          ...(to !== from ? { priorityChange: { from, to } } : {}),
          updatedAt: Date.now(),
        });
      }
      announceStatus(ticket);
    },

    async ticketsAssign(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.assign: ticketId is required');
      }
      if (typeof req.assigneeId !== 'string' || req.assigneeId.length === 0) {
        throw new Error('[ipc] tickets.assign: assigneeId is required');
      }

      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.assign: ticket not found: ${req.ticketId}`);
      }
      const employee = validateTicketParticipant(ticket, req.assigneeId, 'tickets.assign');
      assertEmployed(employee, 'tickets.assign');

      // Capture previous assignee BEFORE the repo write — `ticket`
      // holds the pre-assign row (fetched at the top of the handler).
      const previousAssigneeId = ticket.assigneeId;

      const { threadId, start } = askOnTicket(ticket.companyId, () =>
        handOver(req.ticketId, employee),
      );
      announceStatus(ticket);
      try {
        // Whoever had it until now need not start on it any more.
        orchestrator.callOff({ assignedTicketId: req.ticketId });
      } finally {
        start();
      }

      emitUserAuditEvent('ticket.assigned', ticket.companyId, {
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        assigneeId: req.assigneeId,
        previousAssigneeId,
        threadId,
        assignedAt: Date.now(),
      });
    },

    async ticketsAddParticipant(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.addParticipant: ticketId is required');
      }
      if (typeof req.employeeId !== 'string' || req.employeeId.length === 0) {
        throw new Error('[ipc] tickets.addParticipant: employeeId is required');
      }

      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.addParticipant: ticket not found: ${req.ticketId}`);
      }
      const employee = validateTicketParticipant(ticket, req.employeeId, 'tickets.addParticipant');
      assertEmployed(employee, 'tickets.addParticipant');
      let added = false;
      const { threadId, start } = askOnTicket(ticket.companyId, () => {
        const threadId = ensureTicketThread(ticket);
        ticketsRepo.clearRemoval(req.ticketId, req.employeeId);
        added = ensureTicketMember(threadId, req.employeeId, 'employee');
        return {
          threadId,
          message: {
            authorKind: 'system',
            content: added
              ? `${employee.name} was added to this ticket.`
              : `${employee.name} is already on this ticket.`,
          },
          employeeIds: [req.employeeId],
        };
      });
      const changedAt = Date.now();
      start();

      emitUserAuditEvent('ticket.participantAdded', ticket.companyId, {
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        employeeId: req.employeeId,
        threadId,
        added,
        addedAt: changedAt,
      });
    },

    async ticketsRemoveParticipant(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.removeParticipant: ticketId is required');
      }
      if (typeof req.employeeId !== 'string' || req.employeeId.length === 0) {
        throw new Error('[ipc] tickets.removeParticipant: employeeId is required');
      }

      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.removeParticipant: ticket not found: ${req.ticketId}`);
      }
      const employee = validateTicketParticipant(
        ticket,
        req.employeeId,
        'tickets.removeParticipant',
      );
      const threadId = ticket.threadId;
      // What the schedule asked them to do here is still theirs to do, in their own chat.
      // Its wakeup is stored with the removal, which rules out the turn that waits here.
      runInTransaction(() => {
        ticketsRepo.recordRemoval(req.ticketId, req.employeeId);
        for (const work of threadId ? listWaitingScheduledWork() : []) {
          if (work.threadId !== threadId || work.employeeId !== req.employeeId) continue;
          attachWakeupIfNeeded(work.itemId);
        }
      });
      // Now, so that nobody who is off the ticket is still asked about it.
      if (threadId) orchestrator.callOff({ threadId, employeeId: req.employeeId });
      const wasMember = threadId
        ? threadsRepo
            .listMembers(threadId)
            .some(
              (member) => member.memberId === req.employeeId && member.memberKind === 'employee',
            )
        : false;
      if (threadId) {
        threadsRepo.removeMember({ threadId, memberId: req.employeeId, memberKind: 'employee' });
      }

      const clearedAssignee = ticket.assigneeId === req.employeeId;
      if (clearedAssignee) {
        ticketsRepo.update(req.ticketId, {
          assigneeId: null,
          status: ticket.status === 'done' ? ticket.status : 'open',
        });
      }

      const changedAt = Date.now();
      if (threadId) {
        messagesRepo.append({
          threadId,
          authorId: HUMAN_USER_ID,
          authorKind: 'system',
          content: `${employee.name} was removed from this ticket.${
            clearedAssignee ? ' The ticket is now unassigned.' : ''
          }`,
        });
        threadsRepo.updateLastMessageAt(threadId, changedAt);
      }

      emitUserAuditEvent('ticket.participantRemoved', ticket.companyId, {
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        employeeId: req.employeeId,
        threadId,
        removed: wasMember,
        clearedAssignee,
        removedAt: changedAt,
      });
    },

    async ticketsClose(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.close: ticketId is required');
      }
      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.close: ticket not found: ${req.ticketId}`);
      }
      ticketsRepo.close(req.ticketId);
      announceStatus(ticket);
    },

    async ticketsReopen(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.reopen: ticketId is required');
      }
      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.reopen: ticket not found: ${req.ticketId}`);
      }
      ticketsRepo.reopen(req.ticketId);
      announceStatus(ticket);
    },

    async ticketsAddComment(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.addComment: ticketId is required');
      }
      if (typeof req.content !== 'string' || req.content.trim().length === 0) {
        throw new Error('[ipc] tickets.addComment: content is required');
      }

      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.addComment: ticket not found: ${req.ticketId}`);
      }

      const content = req.content.trim();
      const { messageId, start } = askOnTicket(ticket.companyId, () => {
        const threadId = ensureTicketThread(ticket);
        return {
          threadId,
          message: { authorKind: 'user', content },
          employeeIds: listAnswering(ticket, threadId),
        };
      });
      start();

      // Only people comment through this channel. Employees reply through the orchestrator.
      emitUserAuditEvent('ticket.commentAdded', ticket.companyId, {
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        messageId,
        authorId: HUMAN_USER_ID,
        addedAt: Date.now(),
      });

      return { messageId };
    },

    async ticketsList(req) {
      if (typeof req.companyId !== 'string' || req.companyId.length === 0) {
        throw new Error('[ipc] tickets.list: companyId is required');
      }
      return ticketsRepo.listByCompany(req.companyId).map(rowToTicket);
    },

    async ticketsGet(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.get: ticketId is required');
      }
      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.get: ticket not found: ${req.ticketId}`);
      }

      // Fetch thread messages if the ticket has a discussion thread
      let messages: ChatMessage[] = [];
      if (ticket.threadId) {
        const rows = messagesRepo.listByThread(ticket.threadId);
        messages = rows.map(rowToChatMessage);
      }

      // Fetch assignee
      let assignee: Employee | null = null;
      if (ticket.assigneeId) {
        const empRow = employeesRepo.getById(ticket.assigneeId);
        if (empRow) assignee = rowToEmployee(empRow);
      }
      const participants = listTicketParticipantRows(ticket, ticket.threadId).map(rowToEmployee);
      const opening = ticketsRepo.getOpening(ticket.id);

      return {
        ...rowToTicket(ticket),
        messages,
        openingMessageId: opening?.kind === 'assignment' ? opening.messageId : null,
        assignee,
        participants,
      };
    },
  };
}
