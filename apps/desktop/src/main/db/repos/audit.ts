/**
 * Audit repository — read-only queries on the append-only `events` table
 * for the audit log UI. Adds filtered listing, stats aggregation, and
 * export capabilities on top of the base events repo.
 *
 * Does not write to events — that remains the orchestrator's job via
 * the event bus (invariant #6).
 */

import type { AuditFilter, AuditStats } from '@team-x/shared-types';
import { and, count, desc, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type { Schema } from '../client.js';
import { events } from '../schema.js';

export type { EventRow } from './events.js';

type AuditDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

const DEFAULT_LIMIT = 100;
const TOP_EVENT_TYPES = 10;

const CSV_COLUMNS = [
  'id',
  'companyId',
  'actorId',
  'actorKind',
  'eventType',
  'createdAt',
] as const satisfies ReadonlyArray<keyof typeof events.$inferSelect>;

function csvField(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** What a company did. Pieces of a reply still being written are not actions. */
function recordedBy(companyId: string) {
  return and(eq(events.companyId, companyId), ne(events.eventType, 'token.delta'));
}

function whereFilter(filter: AuditFilter) {
  return and(
    recordedBy(filter.companyId),
    filter.actorId ? eq(events.actorId, filter.actorId) : undefined,
    filter.actorKinds?.length ? inArray(events.actorKind, filter.actorKinds) : undefined,
    filter.eventTypes?.length ? inArray(events.eventType, filter.eventTypes) : undefined,
    filter.fromMs === undefined ? undefined : gte(events.createdAt, filter.fromMs),
    filter.toMs === undefined ? undefined : lte(events.createdAt, filter.toMs),
  );
}

export function createAuditRepo<TRunResult>(db: AuditDb<TRunResult>) {
  /** Every event that matches, newest first. Exports ignore the page being viewed. */
  function listAll(filter: AuditFilter) {
    return db
      .select()
      .from(events)
      .where(whereFilter(filter))
      .orderBy(desc(events.createdAt), desc(events.id))
      .all();
  }

  return {
    /** One page of the audit log. */
    list(filter: AuditFilter) {
      return db
        .select()
        .from(events)
        .where(whereFilter(filter))
        .orderBy(desc(events.createdAt), desc(events.id))
        .limit(filter.limit ?? DEFAULT_LIMIT)
        .offset(filter.offset ?? 0)
        .all();
    },

    /** Totals for the audit header and its event-type filters. */
    stats(companyId: string): AuditStats {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const inCompany = recordedBy(companyId);
      const total = db.select({ value: count() }).from(events).where(inCompany).get();
      const sinceMidnight = db
        .select({ value: count() })
        .from(events)
        .where(and(inCompany, gte(events.createdAt, today.getTime())))
        .get();

      const byType = count();
      return {
        totalEvents: total?.value ?? 0,
        eventsToday: sinceMidnight?.value ?? 0,
        topEventTypes: db
          .select({ eventType: events.eventType, count: byType })
          .from(events)
          .where(inCompany)
          .groupBy(events.eventType)
          .orderBy(desc(byType), events.eventType)
          .limit(TOP_EVENT_TYPES)
          .all(),
      };
    },

    exportJson(filter: AuditFilter): string {
      return JSON.stringify(listAll(filter), null, 2);
    },

    exportCsv(filter: AuditFilter): string {
      const lines = listAll(filter).map((row) =>
        [...CSV_COLUMNS.map((column) => String(row[column])), csvField(row.payloadJson)].join(','),
      );
      return [[...CSV_COLUMNS, 'payload'].join(','), ...lines].join('\n');
    },
  };
}
