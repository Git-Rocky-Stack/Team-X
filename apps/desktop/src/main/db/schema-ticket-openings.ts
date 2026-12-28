/** Which message of a ticket is the ticket itself. It extends `schema.ts`, which is as long as it may get. */

import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { messages, tickets } from './schema.js';

/**
 * Written with the message that says what a ticket asks for. A person can write words
 * that look the same, so nothing can tell it by those.
 */
export const ticketOpenings = sqliteTable(
  'ticket_openings',
  {
    ticketId: text('ticket_id')
      .primaryKey()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    /** How the ticket was given: `assignment` by a person, `delegation` by a colleague or a plan. */
    kind: text('kind').$type<'assignment' | 'delegation'>().notNull(),
  },
  (table) => ({
    messageIdx: index('idx_ticket_openings_message').on(table.messageId),
  }),
);
