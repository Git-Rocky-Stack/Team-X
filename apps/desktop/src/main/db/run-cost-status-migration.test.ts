import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import initSqlJs, { type Database } from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrationsFolder } from './test-helpers.js';

const TAG = '0038_run_cost_status';

function apply(raw: Database, tag: string): void {
  const sql = readFileSync(join(migrationsFolder, `${tag}.sql`), 'utf8');
  for (const statement of sql.split('--> statement-breakpoint')) raw.run(statement);
}

/** Applies every migration before 0038, so rows can be written the way an older app left them. */
function applyEarlier(raw: Database): void {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ tag: string }> };
  for (const { tag } of journal.entries) {
    if (tag === TAG) return;
    apply(raw, tag);
  }
}

function insertRun(
  raw: Database,
  id: string,
  provider: string,
  { cost = '0', tokens = 10, status = 'success' } = {},
): void {
  raw.run(
    `INSERT INTO runs (id, employee_id, provider, model, prompt_tokens, cost_usd, started_at, status)
     VALUES (?, 'employee-1', ?, 'some-model', ?, ?, 1, ?)`,
    [id, provider, tokens, cost, status],
  );
}

function statusOf(raw: Database, table: string, key: string, id: string): unknown {
  return raw.exec(`SELECT cost_status FROM ${table} WHERE ${key} = '${id}'`)[0]?.values[0]?.[0];
}

describe('migration 0038: run cost status', () => {
  let raw: Database;

  beforeEach(async () => {
    const SQL = await initSqlJs();
    raw = new SQL.Database();
    applyEarlier(raw);
  });

  afterEach(() => raw.close());

  it('marks a run that used tokens and cost nothing as unknown', () => {
    insertRun(raw, 'unpriced', 'openai');
    apply(raw, TAG);
    expect(statusOf(raw, 'runs', 'id', 'unpriced')).toBe('unknown');
  });

  it('keeps priced runs, unused runs and local models as known', () => {
    raw.run(
      `INSERT INTO providers (id, name, kind, privacy_tier) VALUES
       ('uuid-ollama', 'My Ollama', 'ollama', 'local'),
       ('uuid-lan', 'LM Studio', 'custom-openai', 'local'),
       ('uuid-cloud', 'Gateway', 'custom-openai', 'proprietary-cloud')`,
    );
    insertRun(raw, 'priced', 'anthropic', { cost: '0.120000' });
    insertRun(raw, 'unused', 'anthropic', { tokens: 0, status: 'error' });
    insertRun(raw, 'seeded-ollama', 'ollama-local');
    insertRun(raw, 'own-ollama', 'uuid-ollama');
    insertRun(raw, 'lan', 'uuid-lan');
    insertRun(raw, 'gateway', 'uuid-cloud');
    apply(raw, TAG);

    for (const id of ['priced', 'unused', 'seeded-ollama', 'own-ollama', 'lan']) {
      expect([id, statusOf(raw, 'runs', 'id', id)]).toEqual([id, 'known']);
    }
    expect(statusOf(raw, 'runs', 'id', 'gateway')).toBe('unknown');
  });

  it('gives a ledger entry the status of its run', () => {
    raw.run("INSERT INTO companies (id, name, slug, created_at) VALUES ('c', 'C', 'c', 1)");
    insertRun(raw, 'unpriced', 'openai');
    insertRun(raw, 'priced', 'anthropic', { cost: '0.120000' });
    for (const runId of ['unpriced', 'priced']) {
      raw.run(
        `INSERT INTO budget_ledger_entries
           (id, company_id, scope_kind, scope_ref_id, run_id, run_kind, employee_id, provider, model,
            amount_usd, occurred_at, created_at)
         VALUES (?, 'c', 'company', 'c', ?, 'work', 'employee-1', 'p', 'm', '0', 1, 1)`,
        [`entry-${runId}`, runId],
      );
    }
    apply(raw, TAG);
    expect(statusOf(raw, 'budget_ledger_entries', 'id', 'entry-unpriced')).toBe('unknown');
    expect(statusOf(raw, 'budget_ledger_entries', 'id', 'entry-priced')).toBe('known');
  });
});
