/**
 * McpHost — singleton MCP connection pool and tool call router.
 *
 * Architectural invariant (from CLAUDE.md):
 * > MCP Host is a singleton in Main. One pool of MCP connections;
 * > agents request tool calls via message passing. Never spawn N MCP
 * > clients from N workers.
 *
 * This service:
 *   1. Manages a pool of MCP server connections (stdio, or over the web)
 *   2. Exposes listTools() and callTool() for the orchestrator
 *   3. Enforces tools_allowed / tools_denied at the host level
 *   4. Tracks health status and auto-reconnects on failure
 *   5. Records all tool calls in the tool_calls table
 *
 * Tool call flow:
 *   runAgent → detects tool_call from AI SDK → calls mcpHost.callTool()
 *   → McpHost checks tools_allowed/denied → routes to MCP server
 *   → returns result → fed back into conversation → agent continues
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FetchLike, Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import type { McpServersRepo, ToolCallsRepo } from '../db/repos/mcp-servers.js';
import type { EventBus } from '../orchestrator/event-bus.js';

import { createLocalNetworkFetch } from './local-gguf/local-network-fetch.js';
import { classifyHost } from './local-gguf/local-network.js';
import {
  type McpExecutableAllowlist,
  ensureCwdExists,
  resolveCwd,
  scrubEnv,
  validateExecutable,
} from './mcp-security.js';
import { type ToolRefusal, pathArguments, toolRefusal } from './tool-permissions.js';

export type McpTransportType = 'stdio' | 'sse';

type TransportFactory = () => Transport;

/**
 * Stand-in server id for `testConnection`. A test connection has no
 * `mcp_servers` row, but the C5 cwd pin derives the child's cwd from an
 * id, so every test connection shares `<userData>/mcp-runtimes/test-connection/`.
 */
const TEST_CONNECTION_SERVER_ID = 'test-connection';

/** How a server that only speaks the older SSE protocol answers the newer one. */
const NOT_SPOKEN_HERE: ReadonlySet<number | undefined> = new Set([400, 404, 405]);

export interface McpServerConfig {
  id: string;
  companyId: string | null;
  name: string;
  transport: McpTransportType;
  configJson: string;
  enabled: boolean;
  lastHealth: string | null;
}

export interface McpServer extends McpServerConfig {
  client: Client;
  tools: Tool[];
  connected: boolean;
}

export interface CallToolArgs {
  companyId: string;
  serverId: string;
  toolName: string;
  toolArgs: Record<string, unknown>;
  runId: string;
  employeeId: string;
  toolsAllowed: string[];
  toolsDenied: string[];
  /** Whether this employee's tools may touch a path on disk. */
  isPathAllowed: (path: string) => boolean | Promise<boolean>;
}

type AuthorityViolationReason = ToolRefusal | 'path-not-allowed';

export interface CallToolResult {
  success: boolean;
  output?: unknown;
  error?: string;
  latencyMs: number;
  status: 'success' | 'error' | 'denied';
}

export interface McpHostDeps {
  mcpServersRepo: McpServersRepo;
  toolCallsRepo: ToolCallsRepo;
  bus: EventBus;
  /** Settings, Privacy. Read on every request, so a change applies to the next one. */
  isLocalOnly: () => boolean;
  /**
   * C5 (audit 2026-05-07) — required for stdio MCP servers. The host
   * pins the child-process cwd to `<userDataDir>/mcp-runtimes/<id>/`
   * to keep transient state out of the spawning process's cwd.
   *
   * Optional only because some test paths (SSE-only setups) never
   * spawn stdio. Stdio connect attempts when this is missing fail
   * with a clear error rather than silently spawning into a wrong dir.
   */
  userDataDir?: string;
  /**
   * C5 (audit 2026-05-07) — required for stdio MCP servers. The host
   * refuses to spawn any binary not in this allowlist. Empty allowlist
   * = no MCP server can spawn (fail-closed).
   *
   * Optional for the same reason as `userDataDir`.
   */
  executableAllowlist?: McpExecutableAllowlist;
  now?: () => number;
}

/**
 * Create the singleton MCP Host.
 *
 * In production, call this once during main process startup and store
 * the instance in a module-level variable. Do NOT create multiple instances.
 */
export function createMcpHost(deps: McpHostDeps) {
  const servers = new Map<string, McpServer>();
  const localNetworkFetch = createLocalNetworkFetch();

  const now = deps.now ?? Date.now;

  function emitAuthorityViolation(
    args: CallToolArgs,
    reason: AuthorityViolationReason,
    resource: { resourceKind: 'capability' | 'path'; resourceId: string },
  ) {
    try {
      deps.bus.emit({
        type: 'authority.violation',
        companyId: args.companyId,
        actorId: args.employeeId,
        actorKind: 'employee',
        payload: {
          ...resource,
          serverId: args.serverId,
          runId: args.runId,
          reason,
        },
      });
    } catch (err) {
      console.error(`[mcp] failed to emit authority.violation for ${args.toolName}:`, err);
    }
  }

  /**
   * Surface a connect-time security violation on the bus. Distinct
   * from `emitAuthorityViolation` (tool-call-level) because the
   * subject here is the spawn config itself: refused command, refused
   * cwd, refused env, sha256 mismatch, etc.
   *
   * Uses `actorKind: 'system'` and the operator's authority context
   * because configuring an MCP server is an operator action, not an
   * employee action. The renderer's audit log surfaces this so an
   * operator who just pasted in a config sees WHY it didn't connect.
   */
  function emitMcpSpawnViolation(config: McpServerConfig, reason: string, detail: string): void {
    try {
      deps.bus.emit({
        type: 'authority.violation',
        companyId: config.companyId ?? 'global',
        actorId: 'system',
        actorKind: 'system',
        payload: {
          resourceKind: 'mcp-spawn',
          resourceId: config.id,
          serverId: config.id,
          serverName: config.name,
          runId: null,
          reason,
          detail,
        },
      });
    } catch (err) {
      console.error(`[mcp] failed to emit spawn-violation for ${config.name}:`, err);
    }
  }

  /**
   * Load all enabled servers from DB and connect to them.
   * Call this on main process startup after migrations run.
   */
  async function initialize(): Promise<void> {
    const configs = deps.mcpServersRepo.listEnabled();
    for (const config of configs) {
      try {
        await connectToServer({
          id: config.id,
          companyId: config.companyId,
          name: config.name,
          transport: config.transport as McpTransportType,
          configJson: config.configJson,
          enabled: config.enabled,
          lastHealth: config.lastHealth,
        });
      } catch (err) {
        console.error(`[mcp] failed to connect to ${config.name}:`, err);
      }
    }
  }

  /**
   * Connect to a single MCP server.
   */
  async function connectToServer(config: McpServerConfig): Promise<void> {
    if (servers.has(config.id)) {
      return; // Already connected
    }

    let transports: TransportFactory[];
    if ((config.transport as McpTransportType) === 'stdio') {
      try {
        const transport = createStdioTransport(config);
        transports = [() => transport];
      } catch (err) {
        // Security-gate failures are recorded as authority violations
        // before they bubble — operators see WHY their config was
        // refused without having to dig into electron logs.
        const message = err instanceof Error ? err.message : String(err);
        // The error object carries a structured `reason` when it came
        // from the security helpers; otherwise default to `spawn-error`.
        const reason =
          err instanceof Error && (err as Error & { reason?: string }).reason
            ? ((err as Error & { reason?: string }).reason as string)
            : 'spawn-error';
        emitMcpSpawnViolation(config, reason, message);
        deps.mcpServersRepo.updateHealth(config.id, `error: ${message}`);
        throw err;
      }
    } else {
      transports = remoteTransports(config.configJson);
    }

    let client: Client | undefined;
    try {
      client = await openClient('team-x-mcp-host', config.name, transports);
      const tools = await client.listTools();

      const server: McpServer = {
        ...config,
        client,
        tools: tools.tools ?? [],
        connected: true,
      };

      servers.set(config.id, server);
      deps.mcpServersRepo.updateHealth(config.id, new Date().toISOString());

      console.log(`[mcp] connected to ${config.name} (${tools.tools?.length ?? 0} tools)`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[mcp] connection failed for ${config.name}:`, message);
      deps.mcpServersRepo.updateHealth(config.id, `error: ${message}`);
      if (client) await closeAfterError(client, config.name);
      throw err;
    }
  }

  /**
   * Connects over the first transport the server speaks. An attempt that fails
   * is closed: `connect` may already have started a process, and only `close`
   * ends it.
   */
  async function openClient(
    clientName: string,
    label: string,
    [create, ...others]: TransportFactory[],
  ): Promise<Client> {
    if (!create) throw new Error('[mcp] no way to reach the server');
    const client = new Client({ name: clientName, version: '0.0.1' });
    try {
      await client.connect(create());
      return client;
    } catch (err) {
      await closeAfterError(client, label);
      const speaksAnother = err instanceof StreamableHTTPError && NOT_SPOKEN_HERE.has(err.code);
      if (!speaksAnother || others.length === 0) throw err;
      return openClient(clientName, label, others);
    }
  }

  /** The caller must see the first error, so one while closing is only logged. */
  async function closeAfterError(client: Client, label: string): Promise<void> {
    await client.close().catch((closeErr: unknown) => {
      console.error(`[mcp] ${label}: close failed after an earlier error:`, closeErr);
    });
  }

  /**
   * Build a stdio transport for a server with the C5 security gates
   * applied (audit 2026-05-07):
   *
   *   1. The command must be on the operator-managed allowlist
   *      (hash-pinned). Bare names are refused — see `validateExecutable`.
   *   2. The child process gets a scrubbed env. Default behavior is
   *      "PATH + a tiny survival set"; the operator's `env` block in
   *      configJson is merged on top.
   *   3. The cwd is pinned to `<userData>/mcp-runtimes/<serverId>/`.
   *      The directory is created on demand so the spawning never
   *      lands in the user's home directory or %CD%.
   *
   * All three gates throw with a structured `reason` string so
   * `connectToServer` can surface a meaningful audit event.
   *
   * This is the ONLY place a stdio transport is constructed. Pooled
   * connections and `testConnection` both come through here; only
   * `command`, `args`, and `env` are read from the config, so any other
   * key in the JSON (a caller-supplied `cwd`, say) never reaches the spawn.
   */
  function createStdioTransport(
    config: Pick<McpServerConfig, 'id' | 'configJson'>,
  ): StdioClientTransport {
    const parsed = JSON.parse(config.configJson) as {
      command: string;
      args?: string[];
      env?: Record<string, string>;
    };

    // --- Gate 1: executable allowlist ---
    if (!deps.executableAllowlist) {
      const err = new Error(
        '[mcp] cannot spawn stdio MCP server: executableAllowlist dep is unwired (C5)',
      ) as Error & { reason?: string };
      err.reason = 'allowlist-unwired';
      throw err;
    }
    const validated = validateExecutable(parsed.command, deps.executableAllowlist);
    if (!validated.ok) {
      const err = new Error(`[mcp] ${validated.message}`) as Error & { reason?: string };
      err.reason = validated.reason;
      throw err;
    }

    // --- Gate 2: env scrub ---
    const scrubbedEnv = scrubEnv(parsed.env);

    // --- Gate 3: cwd pin ---
    if (!deps.userDataDir) {
      const err = new Error(
        '[mcp] cannot spawn stdio MCP server: userDataDir dep is unwired (C5)',
      ) as Error & { reason?: string };
      err.reason = 'userdatadir-unwired';
      throw err;
    }
    const cwd = resolveCwd(deps.userDataDir, config.id);
    ensureCwdExists(cwd);

    return new StdioClientTransport({
      command: validated.resolvedPath,
      args: parsed.args ?? [],
      env: scrubbedEnv,
      cwd,
    });
  }

  /** The ways to reach a server on the web, the likeliest first. */
  function remoteTransports(configJson: string): TransportFactory[] {
    const url = remoteAddress(configJson);
    const options = { fetch: fetchWithinTier };
    const sse = () => new SSEClientTransport(url, options);
    // By convention an address that ends in /sse is one for the older protocol.
    if (url.pathname.endsWith('/sse')) return [sse];
    return [() => new StreamableHTTPClientTransport(url, options), sse];
  }

  /** Every request to a server on the web goes through here. */
  const fetchWithinTier: FetchLike = async (address, init) => {
    if (!deps.isLocalOnly()) return fetch(address, init);
    const { hostname } = new URL(address);
    if (classifyHost(hostname) === 'public') {
      throw new Error(`Team-X is set to Local Only, and ${hostname} is not on your network.`);
    }
    return localNetworkFetch(address, init);
  };

  /** Whether this workspace can use the server now. */
  function isUsable(server: McpServer, companyId: string): boolean {
    if (!server.connected || !server.enabled) return false;
    if (server.companyId !== null && server.companyId !== companyId) return false;
    if (server.transport === 'stdio' || !deps.isLocalOnly()) return true;
    return classifyHost(remoteAddress(server.configJson).hostname) !== 'public';
  }

  /**
   * Open a throwaway connection to a server config that is not in the
   * pool, count its tools, and close it. Backs the `mcp.testConnection`
   * IPC, whose config JSON comes straight from the renderer.
   *
   * The transport is built by the same `createStdioTransport` /
   * `remoteTransports` the pool uses, so a stdio test connection clears
   * the C5 gates (allowlist, env scrub, cwd pin) before any process is
   * spawned, and fails closed when `executableAllowlist` or `userDataDir`
   * is unwired. Throws on any refusal or connection failure.
   *
   * Nothing is pooled and no `mcp_servers` row is touched, so gate
   * refusals here surface to the caller only; unlike `connectToServer`
   * they do not write a health state or emit `authority.violation`.
   */
  async function testConnection(args: {
    transport: McpTransportType;
    configJson: string;
  }): Promise<{ toolCount: number }> {
    const transports =
      args.transport === 'stdio'
        ? [
            () =>
              createStdioTransport({ id: TEST_CONNECTION_SERVER_ID, configJson: args.configJson }),
          ]
        : remoteTransports(args.configJson);

    const client = await openClient('team-x-test-connection', 'test connection', transports);
    let toolCount: number;
    try {
      toolCount = (await client.listTools()).tools?.length ?? 0;
    } catch (err) {
      await closeAfterError(client, 'test connection');
      throw err;
    }
    // With no earlier error to report, a failure to close is the result.
    await client.close();
    return { toolCount };
  }

  /**
   * List all available tools across all connected servers.
   * Filters by company (global + company-specific servers).
   */
  function listTools(companyId: string): Tool[] {
    return [...servers.values()]
      .filter((server) => isUsable(server, companyId))
      .flatMap((server) => server.tools);
  }

  /**
   * Call a tool with enforcement of tools_allowed/denied.
   *
   * This is the critical trust-boundary check: agents cannot bypass
   * tool restrictions via prompting. The host enforces at call time.
   */
  async function callTool(args: CallToolArgs): Promise<CallToolResult> {
    const startTime = now();

    const server = servers.get(args.serverId);

    const refuse = (
      reason: AuthorityViolationReason,
      resource: { resourceKind: 'capability' | 'path'; resourceId: string },
      error: string,
    ): CallToolResult => {
      emitAuthorityViolation(args, reason, resource);
      const result: CallToolResult = { success: false, error, latencyMs: 0, status: 'denied' };
      recordToolCall(args, result);
      return result;
    };

    // 1. The tool itself: a denial wins, then a non-empty allowlist has to cover it.
    const refusal = toolRefusal(
      { toolName: args.toolName, serverName: server?.name },
      { allowed: args.toolsAllowed, denied: args.toolsDenied },
    );
    if (refusal !== null) {
      return refuse(
        refusal,
        { resourceKind: 'capability', resourceId: args.toolName },
        refusal === 'explicit-deny'
          ? `Tool '${args.toolName}' is denied for your role`
          : `Tool '${args.toolName}' is not allowed for your role. Allowed: ${args.toolsAllowed.join(', ')}`,
      );
    }

    // 2. Every place on disk the call names.
    let blockedPath: string | undefined;
    for (const path of pathArguments(args.toolName, args.toolArgs)) {
      if (await args.isPathAllowed(path)) continue;
      blockedPath = path;
      break;
    }
    if (blockedPath !== undefined) {
      return refuse(
        'path-not-allowed',
        { resourceKind: 'path', resourceId: blockedPath },
        `'${blockedPath}' is outside the folders you may use. Give a full path inside one of them.`,
      );
    }

    // 3. The server has to be up
    if (!server || !server.connected) {
      const result: CallToolResult = {
        success: false,
        error: `MCP server '${args.serverId}' is not connected`,
        latencyMs: 0,
        status: 'error',
      };
      recordToolCall(args, result);
      return result;
    }

    // 4. Execute the tool call
    try {
      const result = await server.client.callTool({
        name: args.toolName,
        arguments: args.toolArgs,
      });

      const latencyMs = now() - startTime;
      const callResult: CallToolResult = result.isError
        ? {
            success: false,
            error: textOf(result.content) || `Tool '${args.toolName}' failed without saying why.`,
            latencyMs,
            status: 'error',
          }
        : { success: true, output: result.content, latencyMs, status: 'success' };

      recordToolCall(args, callResult);
      return callResult;
    } catch (err) {
      const latencyMs = now() - startTime;
      const message = err instanceof Error ? err.message : String(err);
      const result: CallToolResult = {
        success: false,
        error: message,
        latencyMs,
        status: 'error',
      };
      recordToolCall(args, result);
      return result;
    }
  }

  /**
   * Record a tool call in the tool_calls table.
   */
  function recordToolCall(args: CallToolArgs, result: CallToolResult): void {
    deps.toolCallsRepo.create({
      runId: args.runId,
      toolName: args.toolName,
      mcpServerId: args.serverId,
      inputJson: JSON.stringify(args.toolArgs),
      outputJson: result.output ? JSON.stringify(result.output).slice(0, 8192) : null,
      latencyMs: result.latencyMs,
      status: result.status,
      error: result.error ?? null,
    });
  }

  /**
   * Disconnect from a server and remove it from the pool.
   */
  async function disconnectServer(serverId: string): Promise<void> {
    const server = servers.get(serverId);
    if (server) {
      try {
        await server.client.close();
      } catch (err) {
        console.error(`[mcp] error disconnecting ${server.name}:`, err);
      }
      servers.delete(serverId);
    }
  }

  /**
   * Shutdown all connections. Call this on app quit.
   */
  async function shutdown(): Promise<void> {
    const shutdownPromises = [];
    for (const [id, server] of servers.entries()) {
      shutdownPromises.push(
        server.client.close().catch((err) => {
          console.error(`[mcp] shutdown error for ${server.name}:`, err);
        }),
      );
      servers.delete(id);
    }
    await Promise.all(shutdownPromises);
    console.log('[mcp] all connections closed');
  }

  /**
   * Get a server by ID (for admin/debug purposes).
   */
  function getServer(serverId: string): McpServer | undefined {
    return servers.get(serverId);
  }

  /**
   * List all connected servers.
   */
  function listServers(): McpServer[] {
    return Array.from(servers.values());
  }

  /**
   * Find the server that owns a given tool, scoped to a company.
   * Searches global servers (companyId=null) and company-specific ones.
   * Returns the serverId or null if no connected server offers the tool.
   */
  function findServerForTool(toolName: string, companyId: string): string | null {
    const server = [...servers.values()].find(
      (candidate) =>
        isUsable(candidate, companyId) && candidate.tools.some((tool) => tool.name === toolName),
    );
    return server?.id ?? null;
  }

  return {
    initialize,
    connectToServer,
    testConnection,
    disconnectServer,
    listTools,
    callTool,
    getServer,
    listServers,
    findServerForTool,
    shutdown,
  };
}

function remoteAddress(configJson: string): URL {
  return new URL((JSON.parse(configJson) as { url: string }).url);
}

/** The words in a tool result, which can also hold images and files. */
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .flatMap((part: { type?: string; text?: string }) =>
      part.type === 'text' && part.text ? [part.text] : [],
    )
    .join('\n');
}

export type McpHost = ReturnType<typeof createMcpHost>;
