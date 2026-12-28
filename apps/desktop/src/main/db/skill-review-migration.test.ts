/**
 * Migration 0047 on a database that the version before it made and filled, with
 * the driver and the migrator of the app.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrationsFolder } from './test-helpers.js';

const TAG = '0047_skill_review';

interface Journal {
  entries: { tag: string }[];
}

describe('migration 0047: skills that nobody reviewed', () => {
  let folder: string;
  let raw: Database.Database;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'teamx-0047-'));
    const older = join(folder, 'migrations');
    cpSync(migrationsFolder, older, { recursive: true });
    const journalPath = join(older, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as Journal;
    const index = journal.entries.findIndex(({ tag }) => tag === TAG);
    expect(index).toBeGreaterThan(0);
    writeFileSync(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, index) }),
    );

    raw = new Database(join(folder, 'team-x.db'));
    raw.pragma('foreign_keys = ON');
    migrate(drizzle(raw), { migrationsFolder: older });
    raw.exec(`INSERT INTO companies (id, name, slug, status, settings_json, created_at)
      VALUES ('alpha', 'Alpha', 'alpha', 'running', '{}', 1)`);
  });

  afterEach(() => {
    raw.close();
    rmSync(folder, { recursive: true, force: true });
  });

  interface Skill {
    kind?: string;
    enabled?: number;
    trust?: string;
    capabilities?: string;
    paths?: string;
  }

  function install(id: string, skill: Skill = {}): void {
    raw
      .prepare(
        `INSERT INTO extensions (id, company_id, kind, name, slug, source_kind, source_ref,
           requested_capabilities_json, requested_paths_json, enabled, trust_state,
           installed_at, updated_at)
         VALUES (?, 'alpha', ?, ?, ?, 'local', 'x', ?, ?, ?, ?, 1, 1)`,
      )
      .run(
        id,
        skill.kind ?? 'skill',
        id,
        id,
        skill.capabilities ?? '["shell"]',
        skill.paths ?? '[]',
        skill.enabled ?? 1,
        skill.trust ?? 'pending-review',
      );
  }

  let requests = 0;
  /** What the app wrote for a request, and for an approval of it. */
  function ask(
    extensionId: string,
    resourceId: string,
    status: string,
    { kind = 'capability', granted = status === 'approved', permission = 'allow' } = {},
  ): void {
    requests += 1;
    raw
      .prepare(
        `INSERT INTO authority_requests (id, extension_id, resource_kind, resource_id,
           requested_permission, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(`request-${requests}`, extensionId, kind, resourceId, permission, status);
    if (!granted) return;
    raw
      .prepare(
        `INSERT INTO authority_grants (id, scope_kind, scope_id, resource_kind, resource_id,
           permission, created_at, updated_at) VALUES (?, 'extension', ?, ?, ?, ?, 1, 1)`,
      )
      .run(`grant-${requests}`, extensionId, kind, resourceId, permission);
  }

  const update = () => migrate(drizzle(raw), { migrationsFolder });
  const everything = () =>
    ['extensions', 'authority_requests', 'authority_grants', 'skill_assignments'].map((table) =>
      raw.prepare(`SELECT * FROM ${table} ORDER BY id`).all(),
    );
  const state = (id: string) =>
    raw
      .prepare('SELECT enabled, trust_state AS trust FROM extensions WHERE id = ?')
      .get(id) as unknown;

  const USED = { enabled: 1, trust: 'trusted' };
  const WAITS = { enabled: 0, trust: 'pending-review' };

  it('keeps a skill in use when a person approved everything it asks for', () => {
    install('approved', { capabilities: '["shell","network"]', paths: '["C:/Alpha"]' });
    ask('approved', 'shell', 'approved');
    ask('approved', 'network', 'approved');
    ask('approved', 'C:/Alpha', 'approved', { kind: 'path' });
    update();
    expect(state('approved')).toEqual(USED);
  });

  it.each<[string, Skill, (id: string) => void]>([
    ['nobody answered', {}, (id) => ask(id, 'shell', 'pending')],
    ['the answer was no', {}, (id) => ask(id, 'shell', 'denied')],
    [
      'one of two is open',
      { capabilities: '["shell","network"]' },
      (id) => {
        ask(id, 'shell', 'approved');
        ask(id, 'network', 'pending');
      },
    ],
    [
      'one of two was denied',
      { capabilities: '["shell"]', paths: '["C:/Alpha"]' },
      (id) => {
        ask(id, 'shell', 'approved');
        ask(id, 'C:/Alpha', 'denied', { kind: 'path' });
      },
    ],
    [
      'it was asked twice, with two answers',
      {},
      (id) => {
        ask(id, 'shell', 'approved');
        ask(id, 'shell', 'denied');
      },
    ],
    [
      'one of two was never asked about',
      { capabilities: '["shell","network"]' },
      (id) => ask(id, 'shell', 'approved'),
    ],
    [
      'a capability was approved, not the folder with that name',
      { capabilities: '[]', paths: '["shell"]' },
      (id) => ask(id, 'shell', 'approved'),
    ],
    [
      'the permission was removed later',
      {},
      (id) => ask(id, 'shell', 'approved', { granted: false }),
    ],
    ['something else was approved', {}, (id) => ask(id, 'network', 'approved')],
    [
      'only a question was approved',
      {},
      (id) => ask(id, 'shell', 'approved', { permission: 'prompt' }),
    ],
    [
      'another skill was approved',
      {},
      () => {
        install('other');
        ask('other', 'shell', 'approved');
      },
    ],
    ['no question was ever asked', {}, () => undefined],
    ['it asks for nothing, so nobody looked at it', { capabilities: '[]' }, () => undefined],
    [
      'what it asks for cannot be read',
      { capabilities: '["shell"' },
      (id) => ask(id, 'shell', 'approved'),
    ],
    [
      'what it asks for is no list',
      { capabilities: '{"a":"shell"}' },
      (id) => ask(id, 'shell', 'approved'),
    ],
    ['its folders cannot be read', { paths: 'C:/Alpha' }, (id) => ask(id, 'shell', 'approved')],
  ])('switches a skill off when %s', (_name, skill, answers) => {
    install('doubtful', skill);
    answers('doubtful');
    update();
    expect(state('doubtful')).toEqual(WAITS);
  });

  it('touches nothing else', () => {
    install('in-use', { trust: 'trusted' });
    install('off', { enabled: 0, trust: 'trusted' });
    install('waits', { enabled: 0 });
    install('refused', { trust: 'denied' });
    install('server', { kind: 'mcp' });
    ask('waits', 'shell', 'approved');
    const before = everything();
    update();
    expect(everything()).toEqual(before);
  });

  it('changes nothing when it runs again, also after a person decided', () => {
    install('approved');
    ask('approved', 'shell', 'approved');
    install('open');
    ask('open', 'shell', 'pending');
    update();
    const sql = readFileSync(join(migrationsFolder, `${TAG}.sql`), 'utf8');
    const again = () => {
      const before = everything();
      update();
      for (const statement of sql.split('--> statement-breakpoint')) raw.exec(statement);
      expect(everything()).toEqual(before);
    };
    expect([state('approved'), state('open')]).toEqual([USED, WAITS]);
    again();

    // The switch in Settings, on for one and off for the other.
    raw.exec("UPDATE extensions SET enabled = 1, trust_state = 'trusted' WHERE id = 'open'");
    raw.exec("UPDATE extensions SET enabled = 0 WHERE id = 'approved'");
    again();
  });
});
