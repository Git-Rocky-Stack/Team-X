/** Who was taken off which ticket. It extends `schema.ts`, which is as long as it may get. */

import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { employees, tickets } from './schema.js';

/** A row goes once the person is added to the ticket again, or is given it. */
export const ticketRemovals = sqliteTable(
  'ticket_removals',
  {
    ticketId: text('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    removedAt: integer('removed_at').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.ticketId, table.employeeId] }),
    employeeIdx: index('idx_ticket_removals_employee').on(table.employeeId),
  }),
);
