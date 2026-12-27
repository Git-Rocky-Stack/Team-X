import type { RunCheckpointKind } from '@team-x/shared-types';
import { and, desc, eq, gte } from 'drizzle-orm';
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

type RunCheckpointsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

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

    getLatestByCompanyThread(companyId: string, threadId: string): RunCheckpointRow | null {
      return (
        db
          .select()
          .from(runCheckpoints)
          .where(
            and(eq(runCheckpoints.companyId, companyId), eq(runCheckpoints.threadId, threadId)),
          )
          .orderBy(desc(runCheckpoints.createdAt))
          .get() ?? null
      );
    },

    /** Deletes what somebody's turns left here while they waited for an approval. */
    deleteAwaitingApproval(input: {
      companyId: string;
      threadId: string;
      employeeId: string;
      since: number;
    }): void {
      db.delete(runCheckpoints)
        .where(
          and(
            eq(runCheckpoints.companyId, input.companyId),
            eq(runCheckpoints.threadId, input.threadId),
            eq(runCheckpoints.employeeId, input.employeeId),
            eq(runCheckpoints.checkpointKind, 'approval-blocked'),
            gte(runCheckpoints.createdAt, input.since),
          ),
        )
        .run();
    },

    /** Changes the objective of turns that waited here for an approval, where it is `from`. */
    reviseAwaitingApproval(input: {
      companyId: string;
      threadId: string;
      since: number;
      from: string;
      to: string;
    }): void {
      db.update(runCheckpoints)
        .set({ objective: input.to })
        .where(
          and(
            eq(runCheckpoints.companyId, input.companyId),
            eq(runCheckpoints.threadId, input.threadId),
            eq(runCheckpoints.objective, input.from),
            eq(runCheckpoints.checkpointKind, 'approval-blocked'),
            gte(runCheckpoints.createdAt, input.since),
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
