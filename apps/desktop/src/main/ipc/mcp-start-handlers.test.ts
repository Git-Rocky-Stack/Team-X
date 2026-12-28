/**
 * When a new MCP server may start: over a real database and a stand-in for the
 * part that starts programs. A server is a program or an address from someone
 * else, so it waits until a person switches it on.
 */

import type { ExtensionsAutonomyMode } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createExtensionsRepo } from '../db/repos/extensions.js';
import { createMcpServersRepo, seedDefaultMcpServers } from '../db/repos/mcp-servers.js';
import { createSettingsRepo } from '../db/repos/settings.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createExtensionsRegistryService } from '../services/extensions-registry-service.js';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

const PROGRAM = {
  name: 'Files',
  transport: 'stdio' as const,
  configJson: JSON.stringify({
    command: 'C:\\Program Files\\nodejs\\node.exe',
    args: ['C:\\Servers\\files.js', '--token', 'secret-argument'],
    env: { API_TOKEN: 'secret-variable' },
  }),
};
const REMOTE = {
  name: 'Search',
  transport: 'sse' as const,
  configJson: JSON.stringify({ url: 'https://search.test/mcp' }),
};

/** Holds what is connected. `connecting` keeps a connection open until the test lets it through. */
function fakeHost() {
  const connected = new Map<string, { id: string; connected: true; tools: never[] }>();
  const host = {
    connected,
    connecting: Promise.resolve(),
    getServer: (id: string) => connected.get(id),
    connectToServer: vi.fn(async ({ id }: { id: string }) => {
      await host.connecting;
      connected.set(id, { id, connected: true, tools: [] });
    }),
    disconnectServer: vi.fn(async (id: string) => {
      connected.delete(id);
    }),
  };
  return host;
}

describe('a new MCP server', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let autonomyMode: ExtensionsAutonomyMode;
  let readMode: () => { autonomyMode: ExtensionsAutonomyMode };
  let host: ReturnType<typeof fakeHost>;
  let mcpServersRepo: ReturnType<typeof createMcpServersRepo>;
  let registry: ReturnType<typeof createExtensionsRegistryService>;
  let api: ReturnType<typeof createIpcHandlers>;
  const bus = { emit: vi.fn() };

  beforeEach(async () => {
    bus.emit.mockReset();
    ctx = await makeTestDb();
    const companiesRepo = createCompaniesRepo(ctx.db);
    companyId = companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    mcpServersRepo = createMcpServersRepo(ctx.db);
    seedDefaultMcpServers(ctx.db);
    registry = createExtensionsRegistryService({
      extensionsRepo: createExtensionsRepo(ctx.db),
      mcpServersRepo,
    });
    autonomyMode = 'balanced';
    readMode = () => ({ autonomyMode });
    host = fakeHost();
    api = createIpcHandlers({
      companiesRepo,
      mcpHost: host,
      mcpServersRepo,
      extensionsRegistry: registry,
      settingsRepo: { getExtensions: () => readMode() },
      bus,
    } as unknown as IpcHandlerDeps);
  });
  afterEach(() => ctx.close());

  const template = () => {
    const [first] = mcpServersRepo.listTemplates();
    if (!first) throw new Error('no template');
    return first.id;
  };
  const ways = {
    'a program': () => api.mcpAddServer({ companyId, ...PROGRAM }),
    'an address': () => api.mcpAddServer({ companyId, ...REMOTE }),
    'a template': () => api.mcpInstallTemplate({ companyId, templateId: template() }),
  };
  const WAYS = Object.entries(ways);
  const trustOf = (serverId: string) =>
    registry.listByCompany(companyId).find((row) => row.runtimeRefId === serverId);
  const shown = async (serverId: string) =>
    (await api.mcpList({ companyId })).find((server) => server.id === serverId);

  describe.each(['balanced', 'conservative'] as const)('under %s', (mode) => {
    beforeEach(() => {
      autonomyMode = mode;
    });

    it.each(WAYS)('stays off until a person switches it on: %s', async (_way, add) => {
      const { serverId } = await add();

      expect(host.connectToServer).not.toHaveBeenCalled();
      expect(mcpServersRepo.getById(serverId)?.enabled).toBe(false);
      expect(trustOf(serverId)).toMatchObject({ enabled: false, trustState: 'pending-review' });
      expect(await shown(serverId)).toMatchObject({ enabled: false, trustState: 'pending-review' });
    });

    it.each(WAYS)('does not start with the next start of Team-X either: %s', async (_way, add) => {
      const { serverId } = await add();
      registry.backfillMcpServers();

      expect(mcpServersRepo.listEnabled()).toEqual([]);
      expect(trustOf(serverId)?.trustState).toBe('pending-review');
    });

    it.each(WAYS)('starts when a person switches it on: %s', async (_way, add) => {
      const { serverId } = await add();
      await api.mcpToggle({ serverId, enabled: true });

      expect([...host.connected.keys()]).toEqual([serverId]);
      expect(mcpServersRepo.getById(serverId)?.enabled).toBe(true);
      expect(trustOf(serverId)).toMatchObject({ enabled: true, trustState: 'trusted' });

      // Reviewed once. Switched off, it is only off.
      await api.mcpToggle({ serverId, enabled: false });
      expect(host.connected.size).toBe(0);
      expect(await shown(serverId)).toMatchObject({ enabled: false, trustState: 'trusted' });
    });
  });

  it.each(WAYS)('starts at once under Autonomous: %s', async (_way, add) => {
    autonomyMode = 'autonomous';
    const { serverId } = await add();

    expect([...host.connected.keys()]).toEqual([serverId]);
    expect(trustOf(serverId)).toMatchObject({ enabled: true, trustState: 'trusted' });
  });

  it('goes on waiting when it could not be reached', async () => {
    const { serverId } = await ways['an address']();
    host.connectToServer.mockRejectedValueOnce(new Error('no answer'));

    await expect(api.mcpToggle({ serverId, enabled: true })).rejects.toThrow('no answer');
    expect(mcpServersRepo.getById(serverId)?.enabled).toBe(false);
    expect(trustOf(serverId)?.trustState).toBe('pending-review');
  });

  it('does not run when Team-X could not save that it is on', async () => {
    const { serverId } = await ways['a program']();
    vi.spyOn(mcpServersRepo, 'updateEnabled').mockImplementationOnce(() => {
      throw new Error('disk full');
    });

    await expect(api.mcpToggle({ serverId, enabled: true })).rejects.toThrow('disk full');
    expect(host.connected.size).toBe(0);
    expect(trustOf(serverId)).toMatchObject({ enabled: false, trustState: 'pending-review' });
  });

  describe('changed again while it is still connecting', () => {
    let serverId: string;
    let letThrough: () => void;
    let first: Promise<void>;

    beforeEach(async () => {
      ({ serverId } = await ways['a program']());
      host.connecting = new Promise((resolve) => {
        letThrough = resolve;
      });
      first = api.mcpToggle({ serverId, enabled: true });
      await vi.waitFor(() => expect(host.connectToServer).toHaveBeenCalled());
    });

    it('is off when the last word was off', async () => {
      const second = api.mcpToggle({ serverId, enabled: false });
      letThrough();
      await Promise.all([first, second]);

      expect(host.connected.size).toBe(0);
      expect(mcpServersRepo.getById(serverId)?.enabled).toBe(false);
    });

    it('does not run on after it was removed', async () => {
      const second = api.mcpRemoveServer({ serverId });
      letThrough();
      await Promise.all([first, second]);

      expect(host.connected.size).toBe(0);
      expect(mcpServersRepo.getById(serverId)).toBeNull();
    });

    it('connects once when it is switched on twice', async () => {
      const second = api.mcpToggle({ serverId, enabled: true });
      letThrough();
      await Promise.all([first, second]);

      expect(host.connectToServer).toHaveBeenCalledTimes(1);
      expect([...host.connected.keys()]).toEqual([serverId]);
    });
  });

  describe('when the setting for new extensions', () => {
    const start = async () => {
      for (const add of Object.values(ways)) await add();
    };

    it.each([
      ['is no JSON', 'autonomous'],
      ['is half saved', '"autonomous'],
      ['is written in another way', '"Autonomous"'],
      ['is a list', '["autonomous"]'],
      ['is empty', 'null'],
      ['is no mode', '"everything"'],
    ])('%s, it waits', async (_what, stored) => {
      const settings = createSettingsRepo(ctx.db);
      settings.seedDefaults();
      readMode = settings.getExtensions;
      settings.setExtensions({ autonomyMode: 'autonomous' });
      await ways['a program']();
      expect(host.connectToServer).toHaveBeenCalledTimes(1);
      host.connectToServer.mockClear();

      ctx.raw.run("UPDATE settings SET value_json = ? WHERE key = 'extensions_autonomy_mode'", [
        stored,
      ]);
      await start();
      expect(host.connectToServer).not.toHaveBeenCalled();
      const servers = await api.mcpList({ companyId });
      expect(servers.map((server) => server.enabled)).toEqual([true, false, false, false]);
    });

    it('is not there, it waits', async () => {
      readMode = createSettingsRepo(ctx.db).getExtensions;
      await start();
      expect(host.connectToServer).not.toHaveBeenCalled();
      const servers = await api.mcpList({ companyId });
      expect(servers.map((server) => server.enabled)).toEqual([false, false, false]);
    });

    it('cannot be read at all, nothing is added', async () => {
      readMode = () => {
        throw new Error('disk I/O error');
      };
      for (const add of Object.values(ways)) await expect(add()).rejects.toThrow('disk I/O error');
      expect(host.connectToServer).not.toHaveBeenCalled();
      expect(await api.mcpList({ companyId })).toEqual([]);
    });
  });

  it.each(['balanced', 'autonomous'] as const)(
    'is not added with a name that hides something, under %s',
    async (mode) => {
      autonomyMode = mode;
      for (const [name, accepted] of [
        ['Files\u200B', 'Files'],
        ['\u202EseliF', 'seliF'],
        ['Fi\u00ADles', 'Files'],
        ['\u0DC1\u0DCA\u200D\u0DBB\u0DD3', '\u0DC1\u0DCA\u0DBB\u0DD3'],
      ] as const) {
        await expect(api.mcpAddServer({ companyId, ...PROGRAM, name })).rejects.toThrow(
          `[ipc] mcp.addServer: the name of this server has characters that nobody sees. This name is accepted: "${accepted}".`,
        );
        expect(await api.mcpList({ companyId })).toEqual([]);
        expect(host.connectToServer).not.toHaveBeenCalled();

        const { serverId } = await api.mcpAddServer({ companyId, ...PROGRAM, name: accepted });
        expect((await shown(serverId))?.name).toBe(accepted);
        await api.mcpRemoveServer({ serverId });
        host.connectToServer.mockClear();
      }
      await expect(
        api.mcpAddServer({ companyId, ...PROGRAM, name: '\u200B\u200B' }),
      ).rejects.toThrow(
        '[ipc] mcp.addServer: the name of this server has only characters that nobody sees. Choose another.',
      );
    },
  );

  it.each([
    ['a picture', '\u2699\uFE0F Tools'],
    ['a Persian word', '\u06A9\u062A\u0627\u0628\u200C\u0647\u0627'],
  ])('may have a name with %s', async (_what, name) => {
    const { serverId } = await api.mcpAddServer({ companyId, ...PROGRAM, name });
    expect((await shown(serverId))?.name).toBe(name);
  });

  it('shows what the name of an older one hides', async () => {
    const serverId = mcpServersRepo.create({
      companyId,
      ...PROGRAM,
      name: 'Files \u202Eelif.live',
      enabled: false,
    });
    expect((await shown(serverId))?.name).toBe('Files \\u{202e}elif.live');
  });

  // It stands beside the switch, so it must name the place that is really reached, and no secret.
  it.each([
    ['a program', PROGRAM.transport, PROGRAM.configJson, 'C:\\Program Files\\nodejs\\node.exe'],
    ['an address', 'sse', { url: 'https://search.test/mcp' }, 'https://search.test'],
    ['a port', 'sse', { url: 'http://192.168.1.5:3000/sse' }, 'http://192.168.1.5:3000'],
    [
      'a key in the address',
      'sse',
      { url: 'https://hooks.test/s/secret-path?key=secret-query#secret-part' },
      'https://hooks.test',
    ],
    [
      'an address that seems to lead elsewhere',
      'sse',
      { url: 'https://github.com:secret@evil.test/mcp' },
      'https://evil.test',
    ],
    [
      'a letter that only looks like another',
      'sse',
      { url: 'https://g\u0456thub.com/mcp' },
      'https://xn--gthub-n2e.com',
    ],
    [
      'a path with a character that turns the letters around',
      'stdio',
      { command: 'C:\\Tools\\\u202Eexe.edon' },
      'C:\\Tools\\\\u{202e}exe.edon',
    ],
    ['something that is no web address', 'sse', { url: 'file:///C:/secret' }, null],
    ['an address nobody can read', 'sse', { url: 'no address' }, null],
    ['no program', 'stdio', { args: ['secret'] }, null],
  ] as const)('says what it starts or reaches: %s', async (_name, transport, config, target) => {
    const configJson = typeof config === 'string' ? config : JSON.stringify(config);
    const { serverId } = await api.mcpAddServer({ companyId, name: 'X', transport, configJson });
    const server = await shown(serverId);

    expect(server?.target).toBe(target);
    expect(JSON.stringify(server)).not.toContain('secret');
  });
});
