/** The indexes the schema declares, the ones the migrations create, and the queries that need them. */
import { is } from 'drizzle-orm';
import { SQLiteTable, getTableConfig } from 'drizzle-orm/sqlite-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from './repos/companies.js';
import { createMessagesRepo } from './repos/messages.js';
import { createThreadsRepo } from './repos/threads.js';
import * as runBillsSchema from './schema-run-bills.js';
import * as ticketOpeningsSchema from './schema-ticket-openings.js';
import * as ticketRemovalsSchema from './schema-ticket-removals.js';
import * as turnRequestsSchema from './schema-turn-requests.js';
import * as withdrawnMessagesSchema from './schema-withdrawn-messages.js';
import * as schema from './schema.js';
import { type TestDbHandle, makeTestDb } from './test-helpers.js';

describe('indexes', () => {
  let ctx: TestDbHandle;
  beforeEach(async () => {
    ctx = await makeTestDb();
  });
  afterEach(() => ctx.close());

  const column = (sql: string, index: number) =>
    (ctx.raw.exec(sql)[0]?.values ?? []).map((row) => String(row[index]));

  it('are all created by a migration', () => {
    const existing = new Set(column("SELECT name FROM sqlite_master WHERE type = 'index'", 0));
    const declared = [
      schema,
      turnRequestsSchema,
      ticketRemovalsSchema,
      runBillsSchema,
      withdrawnMessagesSchema,
      ticketOpeningsSchema,
    ]
      .flatMap((tables) => Object.values(tables))
      .filter((value) => is(value, SQLiteTable))
      .flatMap((table) => getTableConfig(table).indexes.map((index) => index.config.name));

    expect(declared.length).toBeGreaterThan(50);
    expect(declared).toContain('ux_turn_requests_message');
    expect(declared).toContain('idx_ticket_removals_employee');
    expect(declared).toContain('idx_run_bills_posted');
    expect(declared).toContain('idx_withdrawn_messages_message');
    expect(declared).toContain('idx_ticket_openings_message');
    expect(declared.filter((name) => !existing.has(name))).toEqual([]);
  });

  it.each([
    [
      'the event feed',
      "SELECT * FROM events WHERE company_id = 'c' AND created_at < 5 ORDER BY created_at DESC, id DESC LIMIT 50",
      'idx_events_company_created',
    ],
    [
      'the messages of a thread',
      "SELECT * FROM messages WHERE thread_id = 't' ORDER BY created_at",
      'idx_messages_thread_created',
    ],
    [
      'the members of a thread',
      "SELECT * FROM thread_members WHERE thread_id = 't'",
      'idx_thread_members_thread',
    ],
  ])('serve %s without reading or sorting the whole table', (_what, query, index) => {
    const plan = column(`EXPLAIN QUERY PLAN ${query}`, 3).join('\n');
    expect(plan).toContain(index);
    expect(plan).not.toMatch(/SCAN|TEMP B-TREE FOR ORDER BY/);
  });

  it('let the thread list run the same few queries for any number of threads', () => {
    const companyId = createCompaniesRepo(ctx.db).create({ name: 'Acme', slug: 'acme' });
    const threads = createThreadsRepo(ctx.db);
    const messages = createMessagesRepo(ctx.db);
    const prepare = vi.spyOn(ctx.raw, 'prepare');
    const list = () => {
      prepare.mockClear();
      const rows = threads.listByCompanyWithMembers(companyId);
      return { rows, queries: prepare.mock.calls.length };
    };
    const queriesForNone = list().queries;
    const ids = ['old', 'new', 'empty'].map((subject) => {
      const threadId = threads.create({ companyId, kind: 'dm', subject, createdBy: 'rocky' });
      threads.addMember({ threadId, memberId: 'rocky', memberKind: 'user' });
      threads.addMember({ threadId, memberId: `emp-${subject}`, memberKind: 'employee' });
      return threadId;
    });
    for (const threadId of ids.slice(0, 2)) {
      messages.append({ threadId, authorId: 'rocky', authorKind: 'user', content: 'Hi' });
    }
    ctx.raw.run(`UPDATE messages SET created_at = 10 WHERE thread_id = '${ids[0]}'`);
    ctx.raw.run(`UPDATE messages SET created_at = 20 WHERE thread_id = '${ids[1]}'`);
    ctx.raw.run('UPDATE threads SET last_message_at = NULL');

    const { rows, queries } = list();
    expect(queries).toBe(queriesForNone);
    expect(
      rows.map((thread) => [
        thread.subject,
        thread.lastMessageAt,
        thread.members.map((member) => member.memberId),
      ]),
    ).toEqual([
      ['new', 20, ['rocky', 'emp-new']],
      ['old', 10, ['rocky', 'emp-old']],
      ['empty', null, ['rocky', 'emp-empty']],
    ]);
  });
});
