import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import initSqlJs, { type Database } from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrationsFolder } from './test-helpers.js';

const TAG = '0040_turn_requests';
const SOURCE_TAG = '0041_turn_request_source';
const REMOVALS_TAG = '0042_ticket_removals';
const OPENINGS_TAG = '0045_ticket_openings';

function apply(raw: Database, tag: string): void {
  const sql = readFileSync(join(migrationsFolder, `${tag}.sql`), 'utf8');
  for (const statement of sql.split('--> statement-breakpoint')) raw.run(statement);
}

/** Applies every migration before 0040, so rows can be written the way an older app left them. */
function applyEarlier(raw: Database): void {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ tag: string }> };
  for (const { tag } of journal.entries) {
    if (tag === TAG) return;
    apply(raw, tag);
  }
}

describe('migration 0040: turn requests', () => {
  let raw: Database;

  beforeEach(async () => {
    const SQL = await initSqlJs();
    raw = new SQL.Database();
    applyEarlier(raw);
    raw.run(`INSERT INTO companies (id, name, slug, status, settings_json, created_at) VALUES
      ('live', 'Live', 'live', 'running', '{}', 1), ('shelved', 'Shelved', 'shelved', 'archived', '{}', 1)`);
  });
  afterEach(() => raw.close());

  function hire(id: string, companyId: string, { status = 'idle', isSystem = 0 } = {}): void {
    raw.run(
      `INSERT INTO employees (id, company_id, role_pack_id, role_id, role_md_sha, level, name, title,
         status, is_system, created_at) VALUES (?, ?, 'pack', 'role', 'sha', 'ic', ?, 'T', ?, ?, 1)`,
      [id, companyId, id, status, isSystem],
    );
  }

  /** A direct conversation; each message is `author: text`. */
  function talk(threadId: string, companyId: string, employeeId: string, lines: string[]): void {
    raw.run(
      "INSERT INTO threads (id, company_id, kind, created_by, created_at) VALUES (?, ?, 'dm', 'rocky', 1)",
      [threadId, companyId],
    );
    raw.run(
      `INSERT INTO thread_members (thread_id, member_id, member_kind)
       VALUES (?, 'rocky', 'user'), (?, ?, 'employee')`,
      [threadId, threadId, employeeId],
    );
    for (const [index, line] of lines.entries()) {
      const [author = '', ...words] = line.split(': ');
      const text = words.join(': ');
      raw.run(
        `INSERT INTO messages (id, thread_id, author_id, author_kind, content, created_at)
         VALUES (?, ?, ?, ?, ?, 5)`,
        [`${threadId}-${index}`, threadId, author, author === 'rocky' ? 'user' : 'employee', text],
      );
    }
  }

  it('takes over the direct messages that nobody has answered yet', () => {
    hire('iris', 'live');
    hire('omar', 'live');
    hire('gone', 'live', { status: 'fired' });
    hire('robot', 'live', { isSystem: 1 });
    hire('zoe', 'shelved');
    talk('waiting', 'live', 'iris', ['rocky: One', 'iris: Two', 'rocky: Three']);
    // Nothing in an older database keeps somebody from being listed twice.
    raw.run("INSERT INTO thread_members VALUES ('waiting', 'iris', 'employee', NULL)");
    talk('answered', 'live', 'omar', ['rocky: One', 'omar: Two']);
    talk('stopped', 'live', 'omar', ['rocky: One', 'omar: ']);
    talk('fired', 'live', 'gone', ['rocky: One']);
    talk('system', 'live', 'robot', ['rocky: One']);
    talk('archived', 'shelved', 'zoe', ['rocky: One']);

    apply(raw, TAG);

    const [rows] = raw.exec('SELECT kind, thread_id, employee_id, message_id FROM turn_requests');
    expect(rows?.values).toEqual([['chat', 'waiting', 'iris', 'waiting-2']]);
  });

  it('keeps what was queued before a request said what it is for (0041)', () => {
    hire('iris', 'live');
    talk('waiting', 'live', 'iris', ['rocky: One']);
    apply(raw, TAG);

    apply(raw, SOURCE_TAG);

    const [rows] = raw.exec(
      'SELECT message_id, source_kind, source_id, source_at FROM turn_requests',
    );
    expect(rows?.values).toEqual([['waiting-0', null, null, null]]);
  });

  it('remembers who was taken off a ticket by an older version (0042)', () => {
    const people = ['removed', 'returned', 'assigned', 'elsewhere'];
    for (const id of people) hire(id, 'live');
    talk('discussion', 'live', 'returned', []);
    raw.run(
      `INSERT INTO tickets (id, company_id, title, description, status, priority, assignee_id,
         reporter_id, reporter_kind, thread_id, created_at, updated_at)
       VALUES ('t', 'live', 'T', '', 'open', 'medium', 'assigned', 'rocky', 'user', 'discussion', 1, 1)`,
    );
    const log = (id: string, payload: string) =>
      raw.run(
        `INSERT INTO events (id, company_id, actor_id, actor_kind, event_type, payload_json, created_at)
         VALUES (?, 'live', 'rocky', 'user', 'ticket.participantRemoved', ?, 7)`,
        [id, payload],
      );
    for (const employeeId of people.slice(0, 3)) {
      log(employeeId, JSON.stringify({ ticketId: 't', employeeId }));
    }
    log('again', JSON.stringify({ ticketId: 't', employeeId: 'removed' }));
    log('deleted-ticket', JSON.stringify({ ticketId: 'gone', employeeId: 'removed' }));
    log('broken', '{');

    apply(raw, REMOVALS_TAG);

    const [rows] = raw.exec('SELECT ticket_id, employee_id, removed_at FROM ticket_removals');
    expect(rows?.values).toEqual([['t', 'removed', 7]]);
  });

  it('knows which message of an older version is the ticket itself (0045)', () => {
    hire('iris', 'live');
    /** A ticket and what was said on it. The first message is `<id>-0`. */
    const discuss = (id: string, lines: string[]) => {
      talk(id, 'live', 'iris', lines);
      raw.run(
        `INSERT INTO tickets (id, company_id, title, description, status, priority, reporter_id,
           reporter_kind, thread_id, created_at, updated_at)
         VALUES (?, 'live', 'Report', '', 'open', 'medium', 'rocky', 'user', ?, 1, 1)`,
        [id, id],
      );
    };
    const log = (id: string, payload: string, type = 'ticket.commentAdded', at = 7) =>
      raw.run(
        `INSERT INTO events (id, company_id, actor_id, actor_kind, event_type, payload_json, created_at)
         VALUES (?, 'live', 'rocky', 'user', ?, ?, ?)`,
        [id, type, payload, at],
      );
    const handOver = (words: string, ending: string) =>
      `Delegated by Iris: **Report**\n\n${words}\n\n${ending} Reply with your assessment, concrete next action, blockers, and expected handoff.`;
    discuss('assigned', ['rocky: **Ticket: Report**\n\n(no description)', 'rocky: Any news?']);
    discuss('corrected', ['rocky: **Ticket: Old title**\n\nOld words']);
    log('given', JSON.stringify({ ticketId: 'corrected' }), 'ticket.assigned', 9);
    // Before 1.1.1 nothing was logged about a ticket, so a comment looks like this too.
    discuss('unproven', ['rocky: **Ticket: 12**\n\nThat is the one I mean.']);
    discuss('answered', ['rocky: **Ticket: 12**\n\nThat one.']);
    log('given-later', JSON.stringify({ ticketId: 'answered' }), 'ticket.assigned', 9_000_000);
    discuss('delegated', [`iris: ${handOver('Old words', 'Begin work now.')}`]);
    discuss('handed-over', [
      'rocky: Hello',
      `iris: ${handOver('Hi', 'Begin work from this ticket.')}`,
    ]);
    discuss('planned', [`rocky: ${handOver('By the plan', 'Begin work now.')}`]);
    // What an employee says is in no log. Only a handover carries the mark of one.
    discuss('repeated', [`iris: ${handOver('As you asked', 'Begin work now.')}`]);
    discuss('repeated-first', [
      `iris: ${handOver('As you asked', 'Begin work now.')}`,
      `iris: ${handOver('Hi', 'Begin work now.')}`,
    ]);
    raw.run(`UPDATE messages SET is_agent_initiated = 1
      WHERE id IN ('delegated-0', 'handed-over-1', 'repeated-first-1')`);
    discuss('mentioned', ['iris: Delegated by Iris: **Report** is what it says.']);
    discuss('commented', ['rocky: **Ticket: 12** is the one I mean.']);
    discuss('later', ['rocky: Hello', 'rocky: **Ticket: Report**']);
    discuss('employee', ['iris: **Ticket: Report**']);
    discuss('silent', []);
    log('assigned-1', JSON.stringify({ ticketId: 'assigned', messageId: 'assigned-1' }));
    log('commented-0', JSON.stringify({ ticketId: 'commented', messageId: 'commented-0' }));
    log('unnamed', JSON.stringify({ ticketId: 'corrected' }));
    log('broken', '{');

    apply(raw, OPENINGS_TAG);

    const [rows] = raw.exec(
      'SELECT ticket_id, message_id, kind FROM ticket_openings ORDER BY ticket_id',
    );
    expect(rows?.values).toEqual([
      ['assigned', 'assigned-0', 'assignment'],
      ['corrected', 'corrected-0', 'assignment'],
      ['delegated', 'delegated-0', 'delegation'],
      ['handed-over', 'handed-over-1', 'delegation'],
      ['planned', 'planned-0', 'delegation'],
      ['repeated-first', 'repeated-first-1', 'delegation'],
    ]);
  });
});
