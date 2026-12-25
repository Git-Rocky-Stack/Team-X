/** Who pays for a run, and whether the budgets know of it. It extends `schema.ts`, which is as long as it may get. */

import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { runs } from './schema.js';

/**
 * Written when the run opens: the profile somebody is bound to can change before it
 * ends. The ids are kept as they were, like those in the ledger. A run without a row
 * is from an older version, which entered its cost at once.
 */
export const runBills = sqliteTable(
  'run_bills',
  {
    runId: text('run_id')
      .primaryKey()
      .references(() => runs.id, { onDelete: 'cascade' }),
    /** The runtime profile the call goes through. Null: none. */
    runtimeProfileId: text('runtime_profile_id'),
    /** The ticket the work is for, when its conversation is about something else. */
    ticketId: text('ticket_id'),
    /** When its cost was entered in every budget it counts against. */
    postedAt: integer('posted_at'),
  },
  (table) => ({
    postedIdx: index('idx_run_bills_posted').on(table.postedAt),
  }),
);
