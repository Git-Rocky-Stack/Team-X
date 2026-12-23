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

import {
  optionalChoice,
  optionalId,
  optionalJsonTextList,
  optionalNumber,
  optionalText,
  optionalTime,
  optionalTitle,
} from './arguments.js';
import type { HandlerContext } from './context.js';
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
    ensureTicketThread,
    ensureTicketMember,
    validateTicketParticipant,
    validateLinks,
    listTicketParticipantRows,
    enqueueTicketParticipantWakeups,
  } = ctx;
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
      const ticketId = ticketsRepo.create({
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

      // An assignee named here gets a ticket.assigned event of its own, below.
      const createdAt = Date.now();
      emitUserAuditEvent('ticket.created', req.companyId, {
        ticketId,
        companyId: req.companyId,
        title,
        assigneeId,
        createdAt,
      });

      // If assigneeId was provided, trigger immediate assignment flow
      if (req.assigneeId) {
        const employee = employeesRepo.getById(req.assigneeId);
        if (employee) {
          const ticket = ticketsRepo.getById(ticketId);
          if (ticket) {
            // Create the ticket discussion thread
            const threadId = threadsRepo.create({
              companyId: req.companyId,
              kind: 'ticket',
              subject: title,
              createdBy: HUMAN_USER_ID,
            });
            threadsRepo.addMember({
              threadId,
              memberId: HUMAN_USER_ID,
              memberKind: 'user',
            });
            threadsRepo.addMember({
              threadId,
              memberId: req.assigneeId,
              memberKind: 'employee',
            });
            ticketsRepo.setThreadId(ticketId, threadId);
            ticketsRepo.assign(ticketId, req.assigneeId);

            // Post the ticket description as the first message
            const msgContent = `**Ticket: ${title}**\n\n${req.description ?? '(no description)'}`;
            const messageId = messagesRepo.append({
              threadId,
              authorId: HUMAN_USER_ID,
              authorKind: 'user',
              content: msgContent,
            });

            emitUserAuditEvent('ticket.assigned', req.companyId, {
              ticketId,
              companyId: req.companyId,
              assigneeId: req.assigneeId,
              previousAssigneeId: null,
              threadId,
              assignedAt: Date.now(),
            });

            // Enqueue agent work (fire-and-forget)
            orchestrator
              .enqueueChat({
                threadId,
                employeeId: req.assigneeId,
                userMessageId: messageId,
              })
              .catch((err: unknown) => {
                console.error(
                  `[ipc] tickets.create: orchestrator turn failed for ticket=${ticketId}:`,
                  err,
                );
              });
          }
        }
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
      const now = Date.now();
      if (!turned || patchedKeys.length > 0) {
        emitUserAuditEvent('ticket.updated', companyId, {
          ticketId,
          companyId,
          patchedKeys,
          updatedAt: now,
        });
      }
      if (turned && isDone) {
        emitUserAuditEvent('ticket.closed', companyId, { ticketId, companyId, closedAt: now });
      }
      if (turned && wasDone) {
        emitUserAuditEvent('ticket.reopened', companyId, { ticketId, companyId, reopenedAt: now });
      }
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

      ticketsRepo.assign(req.ticketId, req.assigneeId);

      // Create discussion thread if one doesn't exist yet
      let threadId = ticket.threadId;
      if (!threadId) {
        threadId = threadsRepo.create({
          companyId: ticket.companyId,
          kind: 'ticket',
          subject: ticket.title,
          createdBy: HUMAN_USER_ID,
        });
        threadsRepo.addMember({
          threadId,
          memberId: HUMAN_USER_ID,
          memberKind: 'user',
        });
        threadsRepo.addMember({
          threadId,
          memberId: req.assigneeId,
          memberKind: 'employee',
        });
        ticketsRepo.setThreadId(req.ticketId, threadId);

        // Post the ticket description as the first message
        const msgContent = `**Ticket: ${ticket.title}**\n\n${ticket.description || '(no description)'}`;
        const messageId = messagesRepo.append({
          threadId,
          authorId: HUMAN_USER_ID,
          authorKind: 'user',
          content: msgContent,
        });

        // Enqueue agent work
        orchestrator
          .enqueueChat({
            threadId,
            employeeId: req.assigneeId,
            userMessageId: messageId,
          })
          .catch((err: unknown) => {
            console.error(
              `[ipc] tickets.assign: orchestrator turn failed for ticket=${req.ticketId}:`,
              err,
            );
          });
      } else {
        // Thread exists — post a reassignment notice and enqueue
        const msgContent = `Ticket reassigned to ${employee.name} (${employee.title}).`;
        const messageId = messagesRepo.append({
          threadId,
          authorId: HUMAN_USER_ID,
          authorKind: 'system',
          content: msgContent,
        });

        // Ensure new assignee is a thread member
        const members = threadsRepo.listMembers(threadId);
        const alreadyMember = members.some(
          (m) => m.memberId === req.assigneeId && m.memberKind === 'employee',
        );
        if (!alreadyMember) {
          threadsRepo.addMember({
            threadId,
            memberId: req.assigneeId,
            memberKind: 'employee',
          });
        }

        orchestrator
          .enqueueChat({
            threadId,
            employeeId: req.assigneeId,
            userMessageId: messageId,
          })
          .catch((err: unknown) => {
            console.error(
              `[ipc] tickets.assign: orchestrator turn failed for ticket=${req.ticketId}:`,
              err,
            );
          });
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
      const threadId = ensureTicketThread(ticket);
      const added = ensureTicketMember(threadId, req.employeeId, 'employee');
      const changedAt = Date.now();

      const messageId = messagesRepo.append({
        threadId,
        authorId: HUMAN_USER_ID,
        authorKind: 'system',
        content: added
          ? `${employee.name} was added to this ticket.`
          : `${employee.name} is already on this ticket.`,
      });
      threadsRepo.updateLastMessageAt(threadId, changedAt);

      orchestrator
        .enqueueChat({
          threadId,
          employeeId: req.employeeId,
          userMessageId: messageId,
        })
        .catch((err: unknown) => {
          console.error(
            `[ipc] tickets.addParticipant: orchestrator turn failed for ticket=${req.ticketId}, employee=${req.employeeId}:`,
            err,
          );
        });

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
      emitUserAuditEvent('ticket.closed', ticket.companyId, {
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        closedAt: Date.now(),
      });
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
      emitUserAuditEvent('ticket.reopened', ticket.companyId, {
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        reopenedAt: Date.now(),
      });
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

      const threadId = ensureTicketThread(ticket);

      const messageId = messagesRepo.append({
        threadId,
        authorId: HUMAN_USER_ID,
        authorKind: 'user',
        content: req.content.trim(),
      });

      enqueueTicketParticipantWakeups({
        ticket,
        threadId,
        messageId,
        reason: 'tickets.addComment',
      });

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

      return {
        ...rowToTicket(ticket),
        messages,
        assignee,
        participants,
      };
    },
  };
}
