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

import { createAuthorityRepo } from './repos/extensions.js';
import { migrationsFolder } from './test-helpers.js';

const TAG = '0047_skill_review';

interface Journal {
  entries: { tag: string }[];
}

describe('migration 0047: what is on without a review', () => {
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
    manifest?: string | null;
    server?: string | null;
  }

  /** What every version since v1.2.1 writes when it installs a skill. */
  const files = (id: string) =>
    JSON.stringify({ name: id, snapshotDir: `C:\\Users\\me\\Team-X\\skills\\${id}` });

  function install(id: string, skill: Skill = {}): void {
    raw
      .prepare(
        `INSERT INTO extensions (id, company_id, kind, name, slug, source_kind, source_ref,
           requested_capabilities_json, requested_paths_json, enabled, trust_state,
           manifest_json, runtime_ref_id, installed_at, updated_at)
         VALUES (?, 'alpha', ?, ?, ?, 'local', 'x', ?, ?, ?, ?, ?, ?, 1, 1)`,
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
        skill.manifest === undefined ? files(id) : skill.manifest,
        skill.server ?? null,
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

  const setMode = (json: string) =>
    raw
      .prepare(
        `INSERT INTO settings (key, value_json, scope, updated_at)
         VALUES ('extensions_autonomy_mode', ?, 'global', 1)`,
      )
      .run(json);
  /** The open requests, read as the app reads them. */
  const openRequests = (id: string) =>
    createAuthorityRepo(drizzle(raw))
      .listRequestsByCompany('alpha', 'pending')
      .filter(({ extensionId }) => extensionId === id)
      .map(({ resourceKind, resourceId, requestedPermission, employeeId, reviewedAt }) => {
        expect([requestedPermission, employeeId, reviewedAt]).toEqual(['allow', null, null]);
        return `${resourceKind} ${resourceId}`;
      })
      .sort();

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

  // Up to v3.5.0 an import took over whether a skill was on and trusted, and its permissions.
  it.each<[string, string | null]>([
    ['nothing', null],
    ['no folder', '{"name":"imported"}'],
    ['an empty folder name', '{"snapshotDir":""}'],
    ['the folder of another skill', files('other')],
    ['a folder that only ends like its own', '{"snapshotDir":"C:/skills/not-imported"}'],
    ['no text for a folder', '{"snapshotDir":["C:/skills/imported"]}'],
    ['something that cannot be read', '{"snapshotDir":"C:/skills/imported"'],
  ])('switches an imported skill off when its manifest has %s', (_name, manifest) => {
    install('imported', { trust: 'trusted', capabilities: '[]', manifest });
    install('approved-there', { manifest });
    ask('approved-there', 'shell', 'approved');
    update();
    expect([state('imported'), state('approved-there')]).toEqual([WAITS, WAITS]);
  });

  it('asks for nothing on behalf of a skill that has to be installed again', () => {
    install('imported', { trust: 'trusted', manifest: '{}' });
    update();
    expect([state('imported'), openRequests('imported')]).toEqual([WAITS, []]);
  });

  it('keeps an installed skill on every system', () => {
    install('windows', { trust: 'trusted', capabilities: '[]' });
    install('linux', {
      trust: 'trusted',
      capabilities: '[]',
      manifest: '{"snapshotDir":"/home/me/.config/Team-X/skills/linux"}',
    });
    update();
    expect([state('windows'), state('linux')]).toEqual([USED, USED]);
  });

  it('switches an imported server off when there is no server', () => {
    raw.exec(`INSERT INTO mcp_servers (id, company_id, name, transport, installed_at)
      VALUES ('real', 'alpha', 'Real', 'stdio', 1)`);
    install('bridge', { kind: 'mcp', trust: 'trusted', server: 'real' });
    install('no-server', { kind: 'mcp', trust: 'trusted' });
    install('lost-server', { kind: 'mcp', trust: 'trusted', server: 'gone' });
    update();
    expect([state('bridge'), state('no-server'), state('lost-server')]).toEqual([
      USED,
      { ...USED, enabled: 0 },
      { ...USED, enabled: 0 },
    ]);
  });

  // Up to v3.6.0 Balanced asked about folders and eight exact names, and about nothing else.
  it.each<[string, Skill, string[]]>([
    ['everything', { capabilities: '["*"]' }, ['capability *']],
    ['a name in capitals', { capabilities: '["Shell"]' }, ['capability Shell']],
    ['a name with a sign', { capabilities: '["!shell"]' }, ['capability !shell']],
    [
      'names of its own',
      { capabilities: '["bash","run_command","bash"]' },
      ['capability bash', 'capability run_command'],
    ],
    [
      'something harmless and something else',
      { capabilities: '["vault.search","browse"]' },
      ['capability browse', 'capability vault.search'],
    ],
    // Installed under Autonomous, before the person went back.
    [
      'a command and a folder',
      { capabilities: '["shell"]', paths: '["C:/Alpha"]' },
      ['capability shell', 'path C:/Alpha'],
    ],
    ['only a folder', { capabilities: '[]', paths: '["C:/Alpha"]' }, ['path C:/Alpha']],
    [
      'a folder with a harmless name',
      { capabilities: '[]', paths: '["vault.search"]' },
      ['path vault.search'],
    ],
    ['a list that cannot be read', { capabilities: '["shell"' }, []],
    ['something that is no name', { capabilities: '[["shell"],null]' }, []],
  ])('lets a skill wait that nobody was asked about: %s', (_name, skill, asked) => {
    install('unasked', { trust: 'trusted', ...skill });
    update();
    expect([state('unasked'), openRequests('unasked')]).toEqual([WAITS, asked]);
  });

  it('asks only for what is missing', () => {
    install('partly', { trust: 'trusted', capabilities: '["shell","network","browse"]' });
    ask('partly', 'shell', 'approved');
    ask('partly', 'network', 'denied');
    update();
    expect([state('partly'), openRequests('partly')]).toEqual([WAITS, ['capability browse']]);
  });

  it('keeps a skill that asks for no more than Safe allows', () => {
    install('silent', { trust: 'trusted', capabilities: '[]' });
    install('reads', {
      trust: 'trusted',
      capabilities: '["filesystem.read","vault.search"]',
    });
    update();
    expect([state('silent'), state('reads')]).toEqual([USED, USED]);
    expect(openRequests('reads')).toEqual([]);
  });

  it('keeps a skill that nobody was asked about while the mode is Autonomous', () => {
    setMode('"autonomous"');
    install('unasked', { trust: 'trusted', capabilities: '["*"]' });
    install('imported', { trust: 'trusted', manifest: '{}' });
    install('open');
    ask('open', 'shell', 'pending');
    update();
    expect([state('unasked'), openRequests('unasked')]).toEqual([USED, []]);
    expect([state('imported'), state('open')]).toEqual([WAITS, WAITS]);
  });

  it.each(['"balanced"', '"conservative"', '"Autonomous"', 'autonomous', '["autonomous"]'])(
    'lets it wait when the mode is %s',
    (mode) => {
      setMode(mode);
      install('unasked', { trust: 'trusted', capabilities: '["*"]' });
      update();
      expect(state('unasked')).toEqual(WAITS);
    },
  );

  // It said until now that a trusted skill nobody was asked about, and a server without
  // its server, stay on. Those have tests of their own above.
  it('touches nothing else', () => {
    raw.exec(`INSERT INTO mcp_servers (id, company_id, name, transport, installed_at)
      VALUES ('real', 'alpha', 'Real', 'stdio', 1)`);
    install('in-use', { trust: 'trusted' });
    install('off', { enabled: 0, trust: 'trusted' });
    install('waits', { enabled: 0 });
    install('refused', { trust: 'denied' });
    install('server', { kind: 'mcp', server: 'real' });
    ask('in-use', 'shell', 'denied');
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
    install('unasked', { trust: 'trusted', capabilities: '["*","shell"]', paths: '["C:/A"]' });
    install('imported', { trust: 'trusted', manifest: null });
    install('server', { kind: 'mcp', trust: 'trusted' });
    update();
    const sql = readFileSync(join(migrationsFolder, `${TAG}.sql`), 'utf8');
    const again = () => {
      const before = everything();
      update();
      for (const statement of sql.split('--> statement-breakpoint')) raw.exec(statement);
      expect(everything()).toEqual(before);
    };
    expect([state('approved'), state('open')]).toEqual([USED, WAITS]);
    expect([state('unasked'), state('imported')]).toEqual([WAITS, WAITS]);
    expect(openRequests('unasked')).toHaveLength(3);
    again();

    // The switch in Settings, on for one and off for the other.
    raw.exec(
      "UPDATE extensions SET enabled = 1, trust_state = 'trusted' WHERE id IN ('open', 'unasked')",
    );
    raw.exec("UPDATE extensions SET enabled = 0 WHERE id = 'approved'");
    again();
  });
});
