import type { RunCheckpointKind } from '@team-x/shared-types';
import { and, desc, eq, ne, or } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import { runCheckpoints } from '../schema.js';

export type RunCheckpointRow = typeof runCheckpoints.$inferSelect;

export interface CreateRunCheckpointInput {
  companyId: string;
  threadId: string;
  runId?: string | null;
  employeeId?: string | null;
  /** What the turn was asked. */
  messageId?: string | null;
  checkpointKind: RunCheckpointKind;
  objective?: string | null;
  progressSummary: string;
  blockersJson?: string;
  nextAction?: string | null;
  activeArtifactRefsJson?: string;
  unresolvedApprovalRefsJson?: string;
  resumeOriginJson?: string | null;
  createdAt?: number;
}

/** Somebody's turn, by what it answers. */
export interface CheckpointTurn {
  employeeId: string;
  messageId: string;
}

type RunCheckpointsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

const isOf = ({ employeeId, messageId }: CheckpointTurn) =>
  and(eq(runCheckpoints.employeeId, employeeId), eq(runCheckpoints.messageId, messageId));

export function createRunCheckpointsRepo<TRunResult>(db: RunCheckpointsDb<TRunResult>) {
  return {
    create(input: CreateRunCheckpointInput): string {
      const id = nanoid();
      db.insert(runCheckpoints)
        .values({
          id,
          companyId: input.companyId,
          threadId: input.threadId,
          runId: input.runId ?? null,
          employeeId: input.employeeId ?? null,
          messageId: input.messageId ?? null,
          checkpointKind: input.checkpointKind,
          objective: input.objective ?? null,
          progressSummary: input.progressSummary,
          blockersJson: input.blockersJson ?? '[]',
          nextAction: input.nextAction ?? null,
          activeArtifactRefsJson: input.activeArtifactRefsJson ?? '[]',
          unresolvedApprovalRefsJson: input.unresolvedApprovalRefsJson ?? '[]',
          resumeOriginJson: input.resumeOriginJson ?? null,
          createdAt: input.createdAt ?? Date.now(),
        })
        .run();
      return id;
    },

    getById(id: string): RunCheckpointRow | null {
      return db.select().from(runCheckpoints).where(eq(runCheckpoints.id, id)).get() ?? null;
    },

    /**
     * With `reader`, the latest that this turn may read: what a wait for an approval left
     * says what somebody was asked, and that is for the turn that waited.
     */
    getLatestByCompanyThread(
      companyId: string,
      threadId: string,
      reader?: CheckpointTurn,
    ): RunCheckpointRow | null {
      const isForReader =
        reader && or(ne(runCheckpoints.checkpointKind, 'approval-blocked'), isOf(reader));
      return (
        db
          .select()
          .from(runCheckpoints)
          .where(
            and(
              eq(runCheckpoints.companyId, companyId),
              eq(runCheckpoints.threadId, threadId),
              isForReader,
            ),
          )
          .orderBy(desc(runCheckpoints.createdAt))
          .get() ?? null
      );
    },

    /** Deletes what a turn left while it waited for an approval. */
    deleteAwaitingApproval(turn: CheckpointTurn): void {
      db.delete(runCheckpoints)
        .where(and(eq(runCheckpoints.checkpointKind, 'approval-blocked'), isOf(turn)))
        .run();
    },

    /** Changes the objective, where it is `from`, of turns that waited for an approval to answer this. */
    reviseAwaitingApproval(input: { messageId: string; from: string; to: string }): void {
      db.update(runCheckpoints)
        .set({ objective: input.to })
        .where(
          and(
            eq(runCheckpoints.checkpointKind, 'approval-blocked'),
            eq(runCheckpoints.messageId, input.messageId),
            eq(runCheckpoints.objective, input.from),
          ),
        )
        .run();
    },

    listByCompanyThread(companyId: string, threadId: string, limit = 10): RunCheckpointRow[] {
      return db
        .select()
        .from(runCheckpoints)
        .where(and(eq(runCheckpoints.companyId, companyId), eq(runCheckpoints.threadId, threadId)))
        .orderBy(desc(runCheckpoints.createdAt))
        .limit(limit)
        .all();
    },
  };
}

export type RunCheckpointsRepo = ReturnType<typeof createRunCheckpointsRepo>;
