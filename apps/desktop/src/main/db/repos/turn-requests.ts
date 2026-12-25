/**
 * The turns that have been asked for and have not started: who is to answer
 * which message. The orchestrator queues in memory; this is what is left of the
 * queue when the app closes, however it closes. A request goes once its turn
 * starts, or once it is stopped or refused.
 */

import { and, asc, eq } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type { Schema } from '../client.js';
import { turnRequests } from '../schema-turn-requests.js';
import { threads } from '../schema.js';

/** What a turn is for, when that can be called off while the turn waits. */
export type TurnSource =
  /** The entry and the time it was planned for: moved, it is asked for anew. */
  | { kind: 'schedule'; scheduleItemId: string; startsAt: number }
  /** A ticket that nobody had. */
  | { kind: 'work-scan'; ticketId: string };

export interface TurnRequest {
  /** `agent-reply` when a colleague asked: the turn then reads the conversation differently. */
  kind: 'chat' | 'agent-reply';
  threadId: string;
  employeeId: string;
  messageId: string;
  source?: TurnSource;
}

type SourceColumns = Pick<typeof turnRequests.$inferSelect, 'sourceKind' | 'sourceId' | 'sourceAt'>;

function writeSource(source: TurnSource | undefined): SourceColumns {
  switch (source?.kind) {
    case undefined:
      return { sourceKind: null, sourceId: null, sourceAt: null };
    case 'schedule':
      return {
        sourceKind: source.kind,
        sourceId: source.scheduleItemId,
        sourceAt: source.startsAt,
      };
    case 'work-scan':
      return { sourceKind: source.kind, sourceId: source.ticketId, sourceAt: null };
  }
}

function readSource({ sourceKind, sourceId, sourceAt }: SourceColumns): TurnSource | undefined {
  if (sourceKind === null || sourceId === null) return undefined;
  return sourceKind === 'schedule'
    ? { kind: sourceKind, scheduleItemId: sourceId, startsAt: Number(sourceAt) }
    : { kind: sourceKind, ticketId: sourceId };
}

type TurnRequestsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export function createTurnRequestsRepo<TRunResult>(db: TurnRequestsDb<TRunResult>) {
  return {
    /** Asking the same person about the same message twice is one request. */
    add({ kind, threadId, employeeId, messageId, source }: TurnRequest): void {
      db.insert(turnRequests)
        .values({
          kind,
          threadId,
          employeeId,
          messageId,
          createdAt: Date.now(),
          ...writeSource(source),
        })
        .onConflictDoNothing()
        .run();
    },

    remove({ threadId, employeeId, messageId }: Omit<TurnRequest, 'kind' | 'source'>): void {
      db.delete(turnRequests)
        .where(
          and(
            eq(turnRequests.threadId, threadId),
            eq(turnRequests.employeeId, employeeId),
            eq(turnRequests.messageId, messageId),
          ),
        )
        .run();
    },

    /** Every request of every workspace, oldest first. */
    list(): Array<TurnRequest & { companyId: string; createdAt: number }> {
      return db
        .select({
          kind: turnRequests.kind,
          companyId: threads.companyId,
          threadId: turnRequests.threadId,
          employeeId: turnRequests.employeeId,
          messageId: turnRequests.messageId,
          createdAt: turnRequests.createdAt,
          sourceKind: turnRequests.sourceKind,
          sourceId: turnRequests.sourceId,
          sourceAt: turnRequests.sourceAt,
        })
        .from(turnRequests)
        .innerJoin(threads, eq(threads.id, turnRequests.threadId))
        .orderBy(asc(turnRequests.id))
        .all()
        .map(({ sourceKind, sourceId, sourceAt, ...request }) => {
          const source = readSource({ sourceKind, sourceId, sourceAt });
          return source ? { ...request, source } : request;
        });
    },
  };
}

export type TurnRequestsRepo = ReturnType<typeof createTurnRequestsRepo>;
