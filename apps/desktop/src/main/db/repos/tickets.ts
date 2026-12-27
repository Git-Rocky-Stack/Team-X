/**
 * Tickets repository — factory-pattern CRUD for the `tickets` table.
 *
 * Same cross-driver generic typing as `employees.ts`: accepts both
 * `BetterSQLite3Database<Schema>` at runtime and `SQLJsDatabase<Schema>`
 * under tests via `BaseSQLiteDatabase<'sync', TRunResult, Schema>`.
 *
 * Ticket lifecycle:
 *   open → in-progress → done   (happy path)
 *   open → in-progress → blocked → in-progress → done  (with blocks)
 *   done → open  (reopen)
 *
 * The `assign` method does NOT enqueue a WorkItem — that orchestrator
 * integration lives in the IPC handler layer so the repo stays
 * persistence-only.
 */

import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import { ticketOpenings } from '../schema-ticket-openings.js';
import { ticketRemovals } from '../schema-ticket-removals.js';
import { threads, tickets } from '../schema.js';

import { unlessGone } from './employees.js';

export type TicketRow = typeof tickets.$inferSelect;
/** The message that says what a ticket asks for, and how the ticket was given. */
export type TicketOpening = typeof ticketOpenings.$inferSelect;

export interface CreateTicketInput {
  companyId: string;
  title: string;
  description?: string;
  priority?: string;
  status?: string;
  assigneeId?: string | null;
  reporterId: string;
  reporterKind?: string;
  labelsJson?: string;
  dependenciesJson?: string;
  slaHours?: number | null;
  dueAt?: number | null;
  threadId?: string | null;
  closedAt?: number | null;
}

export interface UpdateTicketInput {
  title?: string;
  description?: string;
  priority?: string;
  status?: string;
  labelsJson?: string;
  slaHours?: number | null;
  dueAt?: number | null;
  assigneeId?: string | null;
  goalId?: string | null;
  parentTicketId?: string | null;
  dependenciesJson?: string;
}

type TicketsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export interface AgentWakeupQueueLike {
  queueIssueAssignmentWakeup(input: {
    companyId: string;
    issueId: string;
    assigneeAgentId: string;
    contextSource: string;
    goalId?: string;
    projectId?: string;
  }): Promise<void>;
}

/** A status and what follows from it. Every write that changes the status uses this. */
function statusFields(status: string, now: number) {
  if (status !== 'done') {
    return { status, closedAt: null, assigneeId: unlessGone(tickets.assigneeId) };
  }
  // Finishing it again keeps the time. One left on an open ticket by an older version is not its own.
  const closedAt = sql`CASE WHEN ${tickets.status} = 'done' THEN coalesce(${tickets.closedAt}, ${now}) ELSE ${now} END`;
  return { status, closedAt };
}

export function createTicketsRepo<TRunResult>(
  db: TicketsDb<TRunResult>,
  agentWakeupQueue?: AgentWakeupQueueLike,
) {
  const removalOf = (ticketId: string, employeeId: string) =>
    and(eq(ticketRemovals.ticketId, ticketId), eq(ticketRemovals.employeeId, employeeId));

  function clearRemoval(ticketId: string, employeeId: string): void {
    db.delete(ticketRemovals).where(removalOf(ticketId, employeeId)).run();
  }

  return {
    /**
     * Insert a new ticket and return its id. The `assigneeId` is optional
     * — when set, the IPC handler is responsible for creating the thread
     * and enqueuing the WorkItem (not the repo).
     */
    create(input: CreateTicketInput): string {
      const id = nanoid();
      const now = Date.now();
      db.insert(tickets)
        .values({
          id,
          companyId: input.companyId,
          title: input.title,
          description: input.description ?? '',
          status: input.status ?? 'open',
          priority: input.priority ?? 'medium',
          assigneeId: input.assigneeId ?? null,
          reporterId: input.reporterId,
          reporterKind: input.reporterKind ?? 'user',
          labelsJson: input.labelsJson ?? '[]',
          dependenciesJson: input.dependenciesJson ?? '[]',
          slaHours: input.slaHours ?? null,
          dueAt: input.dueAt ?? null,
          threadId: input.threadId ?? null,
          createdAt: now,
          updatedAt: now,
          closedAt: input.closedAt ?? null,
        })
        .run();
      return id;
    },

    /** Return the ticket with the matching id, or null. */
    getById(id: string): TicketRow | null {
      const row = db.select().from(tickets).where(eq(tickets.id, id)).get();
      return row ?? null;
    },

    /**
     * Return the ticket that a thread is about, or null: the one it is the
     * discussion of, or the one it names (`threads.ticketId`).
     */
    getByThreadId(threadId: string): TicketRow | null {
      const discussed = db.select().from(tickets).where(eq(tickets.threadId, threadId)).get();
      if (discussed) return discussed;
      const named = db
        .select(getTableColumns(tickets))
        .from(tickets)
        .innerJoin(threads, eq(threads.ticketId, tickets.id))
        .where(eq(threads.id, threadId))
        .get();
      return named ?? null;
    },

    /** Return every ticket belonging to a given company, newest first. */
    listByCompany(companyId: string): TicketRow[] {
      return db
        .select()
        .from(tickets)
        .where(eq(tickets.companyId, companyId))
        .all()
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    /** Return every ticket assigned to a given employee. */
    listByAssignee(assigneeId: string): TicketRow[] {
      return db
        .select()
        .from(tickets)
        .where(eq(tickets.assigneeId, assigneeId))
        .all()
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    /**
     * Update mutable ticket fields. Only the fields present in `input`
     * are overwritten — the rest are untouched. Always bumps `updatedAt`.
     */
    update(id: string, input: UpdateTicketInput): void {
      const now = Date.now();
      const set: Record<string, unknown> = { updatedAt: now };
      if (input.title !== undefined) set.title = input.title;
      if (input.description !== undefined) set.description = input.description;
      if (input.priority !== undefined) set.priority = input.priority;
      if (input.status !== undefined) Object.assign(set, statusFields(input.status, now));
      if (input.labelsJson !== undefined) set.labelsJson = input.labelsJson;
      if (input.slaHours !== undefined) set.slaHours = input.slaHours;
      if (input.dueAt !== undefined) set.dueAt = input.dueAt;
      if (input.assigneeId !== undefined) set.assigneeId = input.assigneeId;
      if (input.goalId !== undefined) set.goalId = input.goalId;
      if (input.parentTicketId !== undefined) set.parentTicketId = input.parentTicketId;
      if (input.dependenciesJson !== undefined) set.dependenciesJson = input.dependenciesJson;
      db.update(tickets).set(set).where(eq(tickets.id, id)).run();
    },

    /** Remember that somebody was taken off a ticket, so that nothing puts them back by itself. */
    recordRemoval(ticketId: string, employeeId: string): void {
      const removedAt = Date.now();
      db.insert(ticketRemovals)
        .values({ ticketId, employeeId, removedAt })
        .onConflictDoUpdate({
          target: [ticketRemovals.ticketId, ticketRemovals.employeeId],
          set: { removedAt },
        })
        .run();
    },

    /** Forget it, because somebody added them again. */
    clearRemoval,

    /** Whether somebody was taken off a ticket and not put back since. */
    wasRemoved(ticketId: string, employeeId: string): boolean {
      return (
        db.select().from(ticketRemovals).where(removalOf(ticketId, employeeId)).get() !== undefined
      );
    },

    /** Remember which message says what the ticket asks for. The first one stays that. */
    recordOpening(opening: TicketOpening): void {
      db.insert(ticketOpenings).values(opening).onConflictDoNothing().run();
    },

    /** Null when nobody was given the ticket, or it was given in a conversation that had begun. */
    getOpening(ticketId: string): TicketOpening | null {
      return (
        db.select().from(ticketOpenings).where(eq(ticketOpenings.ticketId, ticketId)).get() ?? null
      );
    },

    /** Set the assignee, who is on the ticket from now on. Does NOT create a thread or enqueue work. */
    assign(id: string, assigneeId: string): void {
      clearRemoval(id, assigneeId);
      const now = Date.now();
      db.update(tickets)
        .set({ ...statusFields('in-progress', now), assigneeId, updatedAt: now })
        .where(eq(tickets.id, id))
        .run();

      // ✅ PROACTIVE EXECUTION: Automatically wake up the assigned agent
      // When a ticket is assigned, trigger agent wakeup immediately
      // This transforms Team-X from "agents wait for chat" to "agents wake up for work"
      if (agentWakeupQueue) {
        // Get the ticket to fetch companyId and goalId for context
        const ticket = db.select().from(tickets).where(eq(tickets.id, id)).get();
        if (ticket) {
          agentWakeupQueue
            .queueIssueAssignmentWakeup({
              companyId: ticket.companyId,
              issueId: id,
              assigneeAgentId: assigneeId,
              contextSource: 'ticket_assignment',
              goalId: ticket.goalId ?? undefined,
              projectId: undefined, // Could be added later
            })
            .catch((err) => {
              console.error(`[tickets] Failed to queue agent wakeup for ${assigneeId}:`, err);
            });
        }
      }
    },

    /** Link a discussion thread to this ticket. */
    setThreadId(id: string, threadId: string): void {
      db.update(tickets).set({ threadId, updatedAt: Date.now() }).where(eq(tickets.id, id)).run();
    },

    /** Finish a ticket. One that is finished already keeps its closing time. */
    close(id: string): void {
      const now = Date.now();
      db.update(tickets)
        .set({ ...statusFields('done', now), updatedAt: now })
        .where(eq(tickets.id, id))
        .run();
    },

    /**
     * Take a finished ticket up again. Any other ticket stays as it is. With
     * `closedAt` that is also one that was finished again since: what was decided
     * about the earlier work says nothing about the later. Returns whether it did.
     */
    reopen(id: string, closedAt?: number | null): boolean {
      const now = Date.now();
      const reopened = db
        .update(tickets)
        .set({ ...statusFields('open', now), updatedAt: now })
        .where(
          and(
            eq(tickets.id, id),
            eq(tickets.status, 'done'),
            closedAt === undefined ? undefined : sql`${tickets.closedAt} is ${closedAt}`,
          ),
        )
        .returning({ id: tickets.id })
        .all();
      return reopened.length > 0;
    },
  };
}

export type TicketsRepo = ReturnType<typeof createTicketsRepo>;
