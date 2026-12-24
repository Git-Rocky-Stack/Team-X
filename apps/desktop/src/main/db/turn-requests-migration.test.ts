import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import initSqlJs, { type Database } from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrationsFolder } from './test-helpers.js';

const TAG = '0040_turn_requests';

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
      const [author = '', text = ''] = line.split(': ');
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
});
