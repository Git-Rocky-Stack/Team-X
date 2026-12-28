import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * McpHost unit tests — exercises the singleton MCP connection pool's
 * business logic: tool-call enforcement (tools_allowed / tools_denied),
 * per-company tool filtering, server routing, connection lifecycle, and
 * the C5 security gates (audit 2026-05-07): hash-pinned executable
 * allowlist, env scrubbing, and cwd pinning.
 *
 * The MCP SDK is fully mocked — no real stdio/SSE connections. The
 * focus is on the trust boundary: agents cannot bypass tool restrictions
 * AND a hostile / misconfigured MCP server cannot inherit secrets from
 * the parent process or escape the per-server cwd.
 */

// ---------------------------------------------------------------------------
// Mock the MCP SDK
// ---------------------------------------------------------------------------

const mockConnect = vi.fn().mockResolvedValue(undefined);
const mockListTools = vi.fn().mockResolvedValue({ tools: [] });
const mockCallTool = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] });
const mockClose = vi.fn().mockResolvedValue(undefined);

// A class: the host calls `new Client(...)`, and Vitest 4 refuses to construct
// an arrow-function mock.
vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: vi.fn(
    class {
      connect = mockConnect;
      listTools = mockListTools;
      callTool = mockCallTool;
      close = mockClose;
    },
  ),
}));

// Capture stdio transport constructor args so the C5 gates' end-state
// (scrubbed env, pinned cwd, resolved command path) is observable in
// tests. `vi.hoisted` is required because `vi.mock` is hoisted ABOVE
// non-vi.hoisted top-level code; without it the factory closes over
// uninitialized references.
const { stdioTransportCalls } = vi.hoisted(() => ({
  stdioTransportCalls: [] as Array<{
    command: string;
    args?: string[];
    env?: Record<string, string>;
    cwd?: string;
  }>,
}));
vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: vi.fn(function (this: object, params: unknown) {
    stdioTransportCalls.push(params as (typeof stdioTransportCalls)[number]);
    Object.assign(this, { params });
  }),
}));

type RemoteFetch = (url: string | URL) => Promise<Response>;

const { remoteTransports, remoteFetches, HttpError } = vi.hoisted(() => ({
  remoteTransports: [] as string[],
  remoteFetches: [] as RemoteFetch[],
  HttpError: class extends Error {
    constructor(readonly code: number) {
      super(`HTTP ${code}`);
    }
  },
}));
vi.mock('@modelcontextprotocol/sdk/client/sse.js', () => ({
  SSEClientTransport: vi.fn(function (this: object, url: URL, options: { fetch: RemoteFetch }) {
    remoteTransports.push(`sse ${url.href}`);
    remoteFetches.push(options.fetch);
  }),
}));
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPClientTransport: vi.fn(function (
    this: object,
    url: URL,
    options: { fetch: RemoteFetch },
  ) {
    remoteTransports.push(`http ${url.href}`);
    remoteFetches.push(options.fetch);
  }),
  StreamableHTTPError: HttpError,
}));

import { present } from '../test-utils/present.js';

import {
  type McpHostDeps,
  type McpServerConfig,
  createMcpHost as createRealMcpHost,
} from './mcp-host.js';
import type { McpExecutableAllowlist } from './mcp-security.js';

// ---------------------------------------------------------------------------
// Test fixtures: a real on-disk fake-binary so the C5 sha256 + file-exists
// gates have something to validate against without mocking node:fs.
// ---------------------------------------------------------------------------

let tmpRoot: string;
let fakeBinaryPath: string;
let userDataDir: string;

beforeAll(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'mcp-host-test-'));
  fakeBinaryPath = join(tmpRoot, 'fake-mcp.sh');
  writeFileSync(fakeBinaryPath, '#!/bin/sh\necho ok\n', 'utf8');
  userDataDir = join(tmpRoot, 'userData');
});

afterAll(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type McpServersRepo = McpHostDeps['mcpServersRepo'];
type ToolCallsRepo = McpHostDeps['toolCallsRepo'];

function makeFakeRepos() {
  const toolCallsCreated: unknown[] = [];
  const mcpServersRepo = {
    listEnabled: vi.fn<McpServersRepo['listEnabled']>(() => []),
    updateHealth: vi.fn<McpServersRepo['updateHealth']>(),
  };
  const toolCallsRepo = {
    create: vi.fn<ToolCallsRepo['create']>((input) => {
      toolCallsCreated.push(input);
      return 'tc-1';
    }),
  };
  return {
    // The host calls only these methods of the two repos.
    mcpServersRepo: mcpServersRepo as typeof mcpServersRepo & McpServersRepo,
    toolCallsRepo: toolCallsRepo as typeof toolCallsRepo & ToolCallsRepo,
    toolCallsCreated,
  };
}

function makeFakeBus(): McpHostDeps['bus'] {
  return { emit: vi.fn(), subscribe: vi.fn() } as unknown as McpHostDeps['bus'];
}

/**
 * Build an in-memory allowlist that authorizes the test fixture
 * binary. Tests that exercise the rejection paths inject a different
 * allowlist (or none) explicitly.
 */
function makeAllowlist(entries?: { command: string; sha256?: string }[]): McpExecutableAllowlist {
  const list = entries ?? [{ command: fakeBinaryPath }];
  return { entries: () => list };
}

type HostDeps = Omit<McpHostDeps, 'isLocalOnly'> & Partial<Pick<McpHostDeps, 'isLocalOnly'>>;

const createMcpHost = (deps: HostDeps) => createRealMcpHost({ isLocalOnly: () => false, ...deps });

const SERVER_CONFIG: McpServerConfig = {
  id: 'srv-1',
  companyId: null,
  name: 'test-mcp',
  transport: 'stdio',
  // C5: command MUST be an absolute path on the allowlist. The fixture
  // path is set up in beforeAll above and the allowlist authorizes it.
  configJson: '', // populated below in beforeAll once fakeBinaryPath is known
  enabled: true,
  lastHealth: null,
};

beforeAll(() => {
  SERVER_CONFIG.configJson = JSON.stringify({
    command: fakeBinaryPath,
    args: ['hello'],
  });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('McpHost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('connect + disconnect lifecycle', () => {
    it('connects to a server and records it', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'read_file', description: 'Read a file', inputSchema: {} }],
      });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer(SERVER_CONFIG);

      expect(host.listServers()).toHaveLength(1);
      expect(host.listServers()[0]?.name).toBe('test-mcp');
      expect(host.listServers()[0]?.connected).toBe(true);
      expect(mcpServersRepo.updateHealth).toHaveBeenCalledWith('srv-1', expect.any(String));
    });

    it('skips connection if server is already connected', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValue({ tools: [] });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer(SERVER_CONFIG);
      await host.connectToServer(SERVER_CONFIG);

      expect(mockConnect).toHaveBeenCalledTimes(1);
    });

    it('disconnects and removes server from pool', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValue({ tools: [] });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer(SERVER_CONFIG);
      expect(host.listServers()).toHaveLength(1);

      await host.disconnectServer('srv-1');
      expect(host.listServers()).toHaveLength(0);
      expect(mockClose).toHaveBeenCalledTimes(1);
    });

    it('shutdown closes all connections', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValue({ tools: [] });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer({ ...SERVER_CONFIG, id: 's1' });
      await host.connectToServer({ ...SERVER_CONFIG, id: 's2', name: 'second' });
      expect(host.listServers()).toHaveLength(2);

      await host.shutdown();
      expect(host.listServers()).toHaveLength(0);
      expect(mockClose).toHaveBeenCalledTimes(2);
    });
  });

  describe('a server on the web', () => {
    const connect = async (url: string, isLocalOnly = () => false) => {
      remoteTransports.length = 0;
      remoteFetches.length = 0;
      const host = createMcpHost({ ...makeFakeRepos(), bus: makeFakeBus(), isLocalOnly });
      const config = { ...SERVER_CONFIG, transport: 'sse' as const };
      await host.connectToServer({ ...config, configJson: JSON.stringify({ url }) });
      return host;
    };

    it('is spoken to over HTTP, or over SSE when its address says so', async () => {
      await connect('https://mcp.example.test/mcp');
      expect(remoteTransports).toEqual(['http https://mcp.example.test/mcp']);
      await connect('https://mcp.example.test/sse');
      expect(remoteTransports).toEqual(['sse https://mcp.example.test/sse']);
    });

    it('is tried over SSE when it does not know the newer way', async () => {
      mockConnect.mockRejectedValueOnce(new HttpError(405));
      const host = await connect('https://mcp.example.test/events');
      expect(remoteTransports).toEqual([
        'http https://mcp.example.test/events',
        'sse https://mcp.example.test/events',
      ]);
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(host.listServers()).toHaveLength(1);
    });

    it('is not tried twice when it is down or refuses the caller', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      for (const error of [new HttpError(503), new HttpError(401), new Error('fetch failed')]) {
        mockConnect.mockRejectedValueOnce(error);
        await expect(connect('https://mcp.example.test/mcp')).rejects.toBe(error);
        expect(remoteTransports).toHaveLength(1);
      }
      logged.mockRestore();
    });

    describe('under Local Only', () => {
      const TOOL = { name: 'look_up', inputSchema: { type: 'object' } };
      let localOnly: boolean;
      const globalFetch = vi.fn(async () => new Response('from the web'));

      beforeEach(() => {
        localOnly = false;
        mockListTools.mockResolvedValue({ tools: [TOOL] });
        globalFetch.mockClear();
        vi.stubGlobal('fetch', globalFetch);
      });

      afterEach(() => {
        mockListTools.mockResolvedValue({ tools: [] });
        vi.unstubAllGlobals();
      });

      it('is not asked anything from the moment the tier changes', async () => {
        await connect('https://mcp.example.test/mcp', () => localOnly);
        const [request] = remoteFetches;
        await expect(request?.('https://mcp.example.test/mcp')).resolves.toBeInstanceOf(Response);

        localOnly = true;

        await expect(request?.('https://mcp.example.test/mcp')).rejects.toThrow(
          'Team-X is set to Local Only, and mcp.example.test is not on your network.',
        );
        expect(globalFetch).toHaveBeenCalledTimes(1);
      });

      it('does not offer its tools', async () => {
        const host = await connect('https://mcp.example.test/mcp', () => localOnly);
        expect(host.listTools('company-A')).toEqual([TOOL]);
        expect(host.findServerForTool('look_up', 'company-A')).toBe('srv-1');

        localOnly = true;

        expect(host.listTools('company-A')).toEqual([]);
        expect(host.findServerForTool('look_up', 'company-A')).toBeNull();
      });

      it('still works when it is on this network', async () => {
        localOnly = true;
        const server = createServer((_request, response) => response.end('from the desk'));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
          const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
          const host = await connect(url, () => localOnly);

          expect(host.listTools('company-A')).toEqual([TOOL]);
          const answer = await remoteFetches[0]?.(url);
          expect(await answer?.text()).toBe('from the desk');
          expect(globalFetch).not.toHaveBeenCalled();
        } finally {
          server.close();
        }
      });
    });
  });

  describe('a server that fails while connecting', () => {
    it('is not left running, and the first error is the one reported', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      mockListTools.mockRejectedValueOnce(new Error('tools/list failed'));
      mockClose.mockRejectedValueOnce(new Error('already gone'));

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });

      await expect(host.connectToServer(SERVER_CONFIG)).rejects.toThrow('tools/list failed');
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(host.listServers()).toHaveLength(0);
      expect(logged).toHaveBeenCalledTimes(2);
      logged.mockRestore();
    });
  });

  describe('listTools — per-company filtering', () => {
    it('returns tools from global servers (companyId=null)', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'global_tool', description: 'Global', inputSchema: {} }],
      });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer({ ...SERVER_CONFIG, companyId: null });

      const tools = host.listTools('company-123');
      expect(tools).toHaveLength(1);
      expect(tools[0]?.name).toBe('global_tool');
    });

    it('returns tools from company-specific servers', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'company_tool', description: 'Specific', inputSchema: {} }],
      });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer({ ...SERVER_CONFIG, companyId: 'company-123' });

      const tools = host.listTools('company-123');
      expect(tools).toHaveLength(1);
      expect(tools[0]?.name).toBe('company_tool');
    });

    it('excludes tools from other companies', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'other_tool', description: 'Other', inputSchema: {} }],
      });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer({ ...SERVER_CONFIG, companyId: 'company-other' });

      const tools = host.listTools('company-123');
      expect(tools).toHaveLength(0);
    });
  });

  describe('findServerForTool — routing', () => {
    it('returns the serverId that owns the tool', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'read_file', description: 'Read', inputSchema: {} }],
      });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer(SERVER_CONFIG);

      expect(host.findServerForTool('read_file', 'any-company')).toBe('srv-1');
    });

    it('returns null when no server has the tool', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mockListTools.mockResolvedValueOnce({ tools: [] });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.connectToServer(SERVER_CONFIG);

      expect(host.findServerForTool('nonexistent', 'any-company')).toBeNull();
    });
  });

  describe('callTool — tools_allowed / tools_denied enforcement', () => {
    // The level of the workspace can be the reason as well as the role, so it blames neither.
    const NOT_ALLOWED =
      "This employee is not allowed to use the tool 'read_file'. A person can allow it in Settings, Extensions, unless the role forbids it.";

    async function setupHostWithTool() {
      const repos = makeFakeRepos();
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'read_file', description: 'Read', inputSchema: {} }],
      });
      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
        now: () => 1000,
      });
      await host.connectToServer(SERVER_CONFIG);
      return { host, repos };
    }

    it('denies a tool that is in tools_denied', async () => {
      const { host, repos } = await setupHostWithTool();

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: { path: '/etc/passwd' },
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: [],
        toolsDenied: ['read_file'],
        isPathAllowed: () => true,
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe('denied');
      expect(result.error).toBe(NOT_ALLOWED);
      // Tool call should still be recorded for audit
      expect(repos.toolCallsRepo.create).toHaveBeenCalledTimes(1);
    });

    it('emits authority.violation when a tool call is denied by authority', async () => {
      const repos = makeFakeRepos();
      const bus = makeFakeBus();
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'read_file', description: 'Read', inputSchema: {} }],
      });

      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus,
        userDataDir,
        executableAllowlist: makeAllowlist(),
        now: () => 1000,
      });
      await host.connectToServer(SERVER_CONFIG);

      await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: {},
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: [],
        toolsDenied: ['read_file'],
        isPathAllowed: () => true,
      });

      expect(bus.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'authority.violation',
          companyId: 'company-1',
          actorId: 'emp-1',
        }),
      );
    });

    it('denies a tool not in tools_allowed when the list is non-empty', async () => {
      const { host } = await setupHostWithTool();

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: {},
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: ['write_file', 'list_dir'],
        toolsDenied: [],
        isPathAllowed: () => true,
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe('denied');
      expect(result.error).toBe(NOT_ALLOWED);
    });

    it('allows a tool when tools_allowed is empty (no allowlist)', async () => {
      const { host } = await setupHostWithTool();
      mockCallTool.mockResolvedValueOnce({ content: [{ type: 'text', text: 'file contents' }] });

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: { path: '/readme.md' },
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: [],
        toolsDenied: [],
        isPathAllowed: () => true,
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe('success');
    });

    it('allows a tool that is in tools_allowed', async () => {
      const { host } = await setupHostWithTool();
      mockCallTool.mockResolvedValueOnce({ content: [{ type: 'text', text: 'ok' }] });

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: {},
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: ['read_file', 'write_file'],
        toolsDenied: [],
        isPathAllowed: () => true,
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe('success');
    });

    it('tools_denied takes precedence over tools_allowed', async () => {
      const { host } = await setupHostWithTool();

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: {},
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: ['read_file'],
        toolsDenied: ['read_file'],
        isPathAllowed: () => true,
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe('denied');
    });

    it('refuses a file call that leaves the allowed folders', async () => {
      const { host, repos } = await setupHostWithTool();

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: { path: 'C:/Users/Ada/.ssh/id_ed25519' },
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: ['filesystem.read'],
        toolsDenied: [],
        isPathAllowed: (path) => path.startsWith('C:/Users/Ada/Documents'),
      });

      expect(result).toMatchObject({ success: false, status: 'denied' });
      expect(result.error).toContain('.ssh');
      expect(mockCallTool).not.toHaveBeenCalled();
      expect(repos.toolCallsRepo.create).toHaveBeenCalledTimes(1);
    });

    it('returns error when server is not connected', async () => {
      const { host } = await setupHostWithTool();

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-nonexistent',
        toolName: 'read_file',
        toolArgs: {},
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: [],
        toolsDenied: [],
        isPathAllowed: () => true,
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe('error');
      expect(result.error).toMatch(/not connected/i);
    });

    it('records every tool call in the tool_calls table', async () => {
      const { host, repos } = await setupHostWithTool();
      mockCallTool.mockResolvedValueOnce({ content: [{ type: 'text', text: 'data' }] });

      await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: { path: '/test' },
        runId: 'run-42',
        employeeId: 'emp-7',
        toolsAllowed: [],
        toolsDenied: [],
        isPathAllowed: () => true,
      });

      expect(repos.toolCallsRepo.create).toHaveBeenCalledTimes(1);
      const recorded = present(repos.toolCallsRepo.create.mock.calls[0]?.[0], 'the recorded call');
      expect(recorded.runId).toBe('run-42');
      expect(recorded.toolName).toBe('read_file');
      expect(recorded.mcpServerId).toBe('srv-1');
      expect(recorded.status).toBe('success');
    });

    it('records a failure the tool reports about itself, in its own words', async () => {
      const { host, repos } = await setupHostWithTool();
      mockCallTool.mockResolvedValueOnce({
        isError: true,
        content: [
          { type: 'text', text: 'No such file: plan.md' },
          { type: 'image', data: '', mimeType: 'image/png' },
          { type: 'text', text: 'Try list_directory.' },
        ],
      });
      const args = {
        companyId: 'co-1',
        serverId: 'srv-1',
        toolName: 'read_file',
        toolArgs: {},
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: [],
        toolsDenied: [],
        isPathAllowed: () => true,
      };

      await expect(host.callTool(args)).resolves.toMatchObject({
        success: false,
        status: 'error',
        error: 'No such file: plan.md\nTry list_directory.',
      });
      expect(repos.toolCallsCreated.at(-1)).toMatchObject({
        status: 'error',
        error: 'No such file: plan.md\nTry list_directory.',
      });

      mockCallTool.mockResolvedValueOnce({ isError: true, content: [] });
      await expect(host.callTool(args)).resolves.toMatchObject({
        success: false,
        error: "Tool 'read_file' failed without saying why.",
      });
    });

    it('measures latency for successful tool calls', async () => {
      const repos = makeFakeRepos();
      let clock = 1000;
      mockListTools.mockResolvedValueOnce({
        tools: [{ name: 'slow_tool', description: 'Slow', inputSchema: {} }],
      });
      mockCallTool.mockImplementationOnce(async () => {
        clock += 250; // Simulate 250ms latency
        return { content: [{ type: 'text', text: 'done' }] };
      });

      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
        now: () => clock,
      });
      await host.connectToServer({ ...SERVER_CONFIG, id: 'srv-slow' });

      const result = await host.callTool({
        companyId: 'company-1',
        serverId: 'srv-slow',
        toolName: 'slow_tool',
        toolArgs: {},
        runId: 'run-1',
        employeeId: 'emp-1',
        toolsAllowed: [],
        toolsDenied: [],
        isPathAllowed: () => true,
      });

      expect(result.latencyMs).toBe(250);
    });
  });

  describe('initialize', () => {
    it('connects to all enabled servers from the database', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mcpServersRepo.listEnabled.mockReturnValue([
        {
          id: 's1',
          companyId: null,
          name: 'mcp-a',
          transport: 'stdio',
          configJson: JSON.stringify({ command: fakeBinaryPath }),
          enabled: true,
          lastHealth: null,
          installedAt: 1,
        },
        {
          id: 's2',
          companyId: null,
          name: 'mcp-b',
          transport: 'stdio',
          configJson: JSON.stringify({ command: fakeBinaryPath }),
          enabled: true,
          lastHealth: null,
          installedAt: 1,
        },
      ]);
      mockListTools.mockResolvedValue({ tools: [] });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      await host.initialize();

      expect(host.listServers()).toHaveLength(2);
    });

    it('continues on connection failure — best-effort initialization', async () => {
      const { mcpServersRepo, toolCallsRepo } = makeFakeRepos();
      mcpServersRepo.listEnabled.mockReturnValue([
        {
          id: 's1',
          companyId: null,
          name: 'mcp-ok',
          transport: 'stdio',
          configJson: JSON.stringify({ command: fakeBinaryPath }),
          enabled: true,
          lastHealth: null,
          installedAt: 1,
        },
        {
          id: 's2',
          companyId: null,
          name: 'mcp-fail',
          transport: 'stdio',
          configJson: JSON.stringify({ command: fakeBinaryPath }),
          enabled: true,
          lastHealth: null,
          installedAt: 1,
        },
      ]);

      // First call succeeds, second fails
      mockConnect
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('connection refused'));
      mockListTools.mockResolvedValue({ tools: [] });

      const host = createMcpHost({
        mcpServersRepo,
        toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await host.initialize();

      // Only the first server should be connected
      expect(host.listServers()).toHaveLength(1);
      expect(host.listServers()[0]?.name).toBe('mcp-ok');
      // The failed server is named in the log, so an operator can find it.
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('[mcp] failed to connect to mcp-fail'),
        expect.objectContaining({ message: 'connection refused' }),
      );
    });
  });

  // -----------------------------------------------------------------
  // C5 — child-process security gates (audit 2026-05-07).
  //
  // Pre-C5 the SDK spawned MCP servers with the parent's full env and
  // an inherited cwd. These tests pin the post-C5 invariants:
  //   - executable allowlist enforced (hash-pinned)
  //   - bare names refused
  //   - empty allowlist = fail-closed
  //   - process.env never inherited wholesale; PATH + tiny survival set only
  //   - cwd pinned under <userData>/mcp-runtimes/<serverId>
  //   - sha256 mismatch = refusal
  //   - rejections emit `authority.violation` with the structured reason
  // -----------------------------------------------------------------

  describe('C5 — stdio spawn security gates', () => {
    beforeEach(() => {
      stdioTransportCalls.length = 0;
    });

    it('refuses to spawn when the executableAllowlist is empty (fail-closed)', async () => {
      const repos = makeFakeRepos();
      const bus = makeFakeBus();
      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus,
        userDataDir,
        executableAllowlist: makeAllowlist([]), // empty
      });

      await expect(host.connectToServer(SERVER_CONFIG)).rejects.toThrow(/allowlist is empty/);
      expect(stdioTransportCalls).toHaveLength(0);
      expect(bus.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'authority.violation',
          actorKind: 'system',
          payload: expect.objectContaining({
            resourceKind: 'mcp-spawn',
            reason: 'allowlist-empty',
          }),
        }),
      );
    });

    it('refuses bare-name commands like "node" — PATH lookup is attacker-controlled', async () => {
      const repos = makeFakeRepos();
      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist([{ command: fakeBinaryPath }]),
      });

      const bareConfig: McpServerConfig = {
        ...SERVER_CONFIG,
        id: 'srv-bare',
        configJson: JSON.stringify({ command: 'node' }),
      };
      await expect(host.connectToServer(bareConfig)).rejects.toThrow(/absolute path/);
      expect(stdioTransportCalls).toHaveLength(0);
    });

    it('refuses absolute paths that are not in the allowlist', async () => {
      const repos = makeFakeRepos();
      const bus = makeFakeBus();
      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus,
        userDataDir,
        executableAllowlist: makeAllowlist([{ command: fakeBinaryPath }]),
      });

      const evilPath = process.platform === 'win32' ? 'C:\\evil\\malware.exe' : '/tmp/evil';
      const evilConfig: McpServerConfig = {
        ...SERVER_CONFIG,
        id: 'srv-evil',
        configJson: JSON.stringify({ command: evilPath }),
      };
      await expect(host.connectToServer(evilConfig)).rejects.toThrow(/not in the allowlist/);
      expect(bus.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ reason: 'not-in-allowlist' }),
        }),
      );
    });

    it('refuses on sha256 mismatch when an entry pins a hash', async () => {
      const repos = makeFakeRepos();
      const bus = makeFakeBus();
      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus,
        userDataDir,
        // Pin a hash that won't match the fixture content.
        executableAllowlist: makeAllowlist([
          { command: fakeBinaryPath, sha256: 'deadbeef'.repeat(8) },
        ]),
      });

      await expect(host.connectToServer({ ...SERVER_CONFIG, id: 'srv-pin' })).rejects.toThrow(
        /sha256/,
      );
      expect(bus.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ reason: 'sha256-mismatch' }),
        }),
      );
    });

    it('passes a SCRUBBED env to the stdio transport — no process.env secrets', async () => {
      // Plant an obvious secret in process.env to prove it does not leak.
      const sentinelKey = 'C5_TEST_OPENAI_API_KEY';
      const sentinelValue = `sk-leak-${Date.now()}`;
      process.env[sentinelKey] = sentinelValue;

      try {
        const host = createMcpHost({
          mcpServersRepo: makeFakeRepos().mcpServersRepo,
          toolCallsRepo: makeFakeRepos().toolCallsRepo,
          bus: makeFakeBus(),
          userDataDir,
          executableAllowlist: makeAllowlist(),
        });
        mockListTools.mockResolvedValueOnce({ tools: [] });
        await host.connectToServer(SERVER_CONFIG);

        expect(stdioTransportCalls).toHaveLength(1);
        const env = stdioTransportCalls[0]?.env ?? {};
        // The parent's secret never reaches the child's env.
        expect(env).not.toHaveProperty(sentinelKey);
        // PATH (or Path on Windows) DOES land — without it the child
        // can't find its language runtime.
        expect(env.PATH || env.Path).toBeTruthy();
      } finally {
        delete process.env[sentinelKey];
      }
    });

    it('merges user-supplied env on top of the scrubbed defaults', async () => {
      const host = createMcpHost({
        mcpServersRepo: makeFakeRepos().mcpServersRepo,
        toolCallsRepo: makeFakeRepos().toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      mockListTools.mockResolvedValueOnce({ tools: [] });

      const config: McpServerConfig = {
        ...SERVER_CONFIG,
        id: 'srv-userenv',
        configJson: JSON.stringify({
          command: fakeBinaryPath,
          env: { CUSTOM_FLAG: '1', NODE_ENV: 'production' },
        }),
      };
      await host.connectToServer(config);
      expect(stdioTransportCalls).toHaveLength(1);
      const env = stdioTransportCalls[0]?.env ?? {};
      expect(env.CUSTOM_FLAG).toBe('1');
      expect(env.NODE_ENV).toBe('production');
    });

    it('pins the child cwd to <userData>/mcp-runtimes/<serverId> and creates it on demand', async () => {
      const host = createMcpHost({
        mcpServersRepo: makeFakeRepos().mcpServersRepo,
        toolCallsRepo: makeFakeRepos().toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist(),
      });
      mockListTools.mockResolvedValueOnce({ tools: [] });
      await host.connectToServer({ ...SERVER_CONFIG, id: 'srv-cwd' });

      expect(stdioTransportCalls).toHaveLength(1);
      const cwd = stdioTransportCalls[0]?.cwd;
      expect(cwd).toBe(join(userDataDir, 'mcp-runtimes', 'srv-cwd'));
      // The directory was actually created.
      // biome-ignore lint/style/noNonNullAssertion: prior expect(cwd).toBe(...) would have already failed the test if cwd were undefined; this assertion just satisfies the type narrowing for the existsSync call
      expect(existsSync(cwd!)).toBe(true);
    });

    it('refuses to spawn when userDataDir dep is unwired', async () => {
      const host = createMcpHost({
        mcpServersRepo: makeFakeRepos().mcpServersRepo,
        toolCallsRepo: makeFakeRepos().toolCallsRepo,
        bus: makeFakeBus(),
        // userDataDir intentionally omitted
        executableAllowlist: makeAllowlist(),
      });
      await expect(host.connectToServer(SERVER_CONFIG)).rejects.toThrow(/userDataDir/);
    });

    it('refuses to spawn when executableAllowlist dep is unwired', async () => {
      const host = createMcpHost({
        mcpServersRepo: makeFakeRepos().mcpServersRepo,
        toolCallsRepo: makeFakeRepos().toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        // executableAllowlist intentionally omitted
      });
      await expect(host.connectToServer(SERVER_CONFIG)).rejects.toThrow(/executableAllowlist/);
    });

    it('records the failed health state so the operator can see WHY', async () => {
      const repos = makeFakeRepos();
      const host = createMcpHost({
        mcpServersRepo: repos.mcpServersRepo,
        toolCallsRepo: repos.toolCallsRepo,
        bus: makeFakeBus(),
        userDataDir,
        executableAllowlist: makeAllowlist([]), // empty → reject
      });
      await expect(host.connectToServer(SERVER_CONFIG)).rejects.toThrow();
      expect(repos.mcpServersRepo.updateHealth).toHaveBeenCalledWith(
        SERVER_CONFIG.id,
        expect.stringMatching(/error: .*allowlist is empty/),
      );
    });
  });
});
