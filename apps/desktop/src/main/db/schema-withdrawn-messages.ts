/** Requests that are not to be done any more. It extends `schema.ts`, which is as long as it may get. */

import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { employees, messages } from './schema.js';

/**
 * Messages the chat goes on showing, but which no later turn may read: next to a new
 * message they would look like something still to do.
 */
export const withdrawnMessages = sqliteTable(
  'withdrawn_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    /** Who does not read it any more. Null: nobody does. */
    employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }),
  },
  (table) => ({
    messageIdx: index('idx_withdrawn_messages_message').on(table.messageId),
    employeeIdx: index('idx_withdrawn_messages_employee').on(table.employeeId),
  }),
);
