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

export interface TurnRequest {
  /** `agent-reply` when a colleague asked: the turn then reads the conversation differently. */
  kind: 'chat' | 'agent-reply';
  threadId: string;
  employeeId: string;
  messageId: string;
}

type TurnRequestsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export function createTurnRequestsRepo<TRunResult>(db: TurnRequestsDb<TRunResult>) {
  return {
    /** Asking the same person about the same message twice is one request. */
    add({ kind, threadId, employeeId, messageId }: TurnRequest): void {
      db.insert(turnRequests)
        .values({ kind, threadId, employeeId, messageId, createdAt: Date.now() })
        .onConflictDoNothing()
        .run();
    },

    remove({ threadId, employeeId, messageId }: Omit<TurnRequest, 'kind'>): void {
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
        })
        .from(turnRequests)
        .innerJoin(threads, eq(threads.id, turnRequests.threadId))
        .orderBy(asc(turnRequests.id))
        .all();
    },
  };
}

export type TurnRequestsRepo = ReturnType<typeof createTurnRequestsRepo>;
