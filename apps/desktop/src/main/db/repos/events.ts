/**
 * Events repository — append-only source of truth for the live cockpit
 * dashboard. Per CLAUDE.md invariant #6: orchestrator writes, renderer
 * subscribes. This file exposes the ONLY write API; all other repos
 * should funnel events through here rather than insert into the events
 * table directly.
 *
 * Intentional schema asymmetry (see the deliberate note in schema.ts):
 * events.company_id is NOT FK-constrained. The event log must survive
 * company soft-delete so audit history is preserved. This is tested in
 * events.test.ts to codify the invariant.
 *
 * Cursor model:
 *
 * The plan originally specified `since(cursor)` using `id > cursor`,
 * but events.id is a nanoid text value — not monotonic. In Phase 1
 * we use `createdAt` (integer ms) as the cursor instead. The renderer
 * calls `since(lastSeenCreatedAt)` to poll for new events.
 *
 * Event rows use a repo-local monotonic timestamp: if multiple appends
 * land in the same millisecond, later rows receive `previous + 1`.
 * That preserves the numeric cursor shape while preventing same-ms
 * replay gaps and unstable event ordering.
 *
 * Cross-driver generic typing — same pattern as the other repos.
 */

import type { ActorKind } from '@team-x/shared-types';
import { and, asc, desc, eq, gt, lt, ne } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import { events } from '../schema.js';

export type EventRow = typeof events.$inferSelect;

/**
 * Re-export the canonical `ActorKind` from shared-types so callers can
 * import everything from this repo module without reaching across the
 * workspace boundary. Consumers outside `db/repos/` should prefer the
 * direct `@team-x/shared-types` import.
 */
export type { ActorKind };

export interface AppendEventInput {
  companyId: string;
  actorId: string;
  actorKind: ActorKind;
  eventType: string;
  payload: unknown;
  /**
   * W3C-format trace ID propagated by the orchestrator that emitted this
   * event. Persisted into `events.trace_id` (migration 0035) so the
   * dashboard can join `runs ⋈ events ON trace_id` for end-to-end
   * forensic reconstruction. Optional only because legacy / pre-H4
   * callers may not supply one; new orchestrator code MUST. Audit
   * 2026-05-07 H4.
   */
  traceId?: string;
}

/**
 * Result of a successful `append`. Carries both the generated id AND
 * the exact `createdAt` that was persisted to the row.
 *
 * Why both? The event bus (see `main/orchestrator/event-bus.ts`)
 * persists, then fans the same event out to in-memory subscribers.
 * Subscribers must receive the authoritative timestamp, not a
 * recomputed one — otherwise a late `replaySince(cursor)` could
 * duplicate-fire or silently drop events when the bus-captured
 * time differed from the DB-captured time by even a single ms.
 */
export interface AppendEventResult {
  id: string;
  createdAt: number;
}

type EventsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export function createEventsRepo<TRunResult>(db: EventsDb<TRunResult>) {
  let lastCreatedAt = 0;

  return {
    /**
     * Append a new event to the log. Returns the generated id AND the
     * `createdAt` actually persisted — callers that need to stream the
     * same event to in-memory subscribers (e.g. the event bus) must
     * use this returned timestamp, NOT call `Date.now()` again.
     *
     * There is no `update` or `delete` — this table is append-only
     * by design (invariant #6).
     */
    append(input: AppendEventInput): AppendEventResult {
      const id = nanoid();
      const createdAt = Math.max(Date.now(), lastCreatedAt + 1);
      lastCreatedAt = createdAt;
      db.insert(events)
        .values({
          id,
          companyId: input.companyId,
          actorId: input.actorId,
          actorKind: input.actorKind,
          eventType: input.eventType,
          payloadJson: JSON.stringify(input.payload),
          createdAt,
          traceId: input.traceId ?? null,
        })
        .run();
      return { id, createdAt };
    },

    /**
     * Return every event with `createdAt > cursor`, ordered oldest-first.
     * Pass `0` to fetch the entire log. See the cursor model note at the
     * top of this file for the ms-tie limitation.
     */
    since(cursor: number): EventRow[] {
      return db
        .select()
        .from(events)
        .where(and(gt(events.createdAt, cursor)))
        .orderBy(asc(events.createdAt), asc(events.id))
        .all();
    },

    /**
     * Paginated newest-first event list for the timeline subview.
     * Returns up to `limit` events for the given company, ordered by
     * `createdAt DESC`. Pass `cursor` (a createdAt timestamp) to fetch
     * events older than the last page's final entry.
     *
     * Leaves out `token.delta`: one reply streams hundreds of them, which
     * would crowd everything else off the page.
     */
    listByCompany(companyId: string, cursor: number | undefined, limit: number): EventRow[] {
      const conditions = [eq(events.companyId, companyId), ne(events.eventType, 'token.delta')];
      if (cursor !== undefined) {
        conditions.push(lt(events.createdAt, cursor));
      }
      return db
        .select()
        .from(events)
        .where(and(...conditions))
        .orderBy(desc(events.createdAt), desc(events.id))
        .limit(limit)
        .all();
    },

    /**
     * Return every event sharing the given W3C trace ID, oldest-first.
     * This is the H4 reconstruction query — the dashboard joins
     * `runs.listByTraceId(traceId)` against this list to render an
     * end-to-end agentic / chat / copilot run timeline. Backed by the
     * `idx_events_trace_id` index from migration 0035 so this query is
     * cheap on a large `events` table. Audit 2026-05-07 H4.
     */
    listByTraceId(traceId: string): EventRow[] {
      return db
        .select()
        .from(events)
        .where(eq(events.traceId, traceId))
        .orderBy(asc(events.createdAt), asc(events.id))
        .all();
    },
  };
}
