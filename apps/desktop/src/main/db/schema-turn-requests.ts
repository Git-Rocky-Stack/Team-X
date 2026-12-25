/** The queue of turns. It extends `schema.ts`, which is as long as it may get. */

import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { employees, messages, threads } from './schema.js';

/**
 * Turns that have been asked for and have not started: who is to answer which
 * message. A row goes once its turn starts, or is stopped or refused.
 */
export const turnRequests = sqliteTable(
  'turn_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').$type<'chat' | 'agent-reply'>().notNull(),
    threadId: text('thread_id')
      .notNull()
      .references(() => threads.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
    /** What the turn is for, when that can be called off while it waits. */
    sourceKind: text('source_kind').$type<
      'schedule' | 'work-scan' | 'assignment' | 'delegation' | 'reassignment'
    >(),
    /** The schedule entry, or the ticket. */
    sourceId: text('source_id'),
    /** The time the schedule entry was planned for. */
    sourceAt: integer('source_at'),
  },
  (table) => ({
    messageUniqueIdx: uniqueIndex('ux_turn_requests_message').on(
      table.threadId,
      table.employeeId,
      table.messageId,
    ),
    employeeIdx: index('idx_turn_requests_employee').on(table.employeeId),
    messageIdx: index('idx_turn_requests_message').on(table.messageId),
  }),
);
