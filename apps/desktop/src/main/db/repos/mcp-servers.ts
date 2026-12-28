/**
 * Repositories for MCP servers and tool calls.
 */

import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import { extensions, mcpServers, toolCalls } from '../schema.js';

type McpDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export interface McpServerRow {
  id: string;
  companyId: string | null;
  name: string;
  transport: string;
  configJson: string;
  enabled: boolean;
  lastHealth: string | null;
  installedAt: number;
}

export interface CreateMcpServerInput {
  companyId: string | null;
  name: string;
  transport: 'stdio' | 'sse';
  configJson: string;
  /** Whether it may start. Someone has to say so, since a server is a program or an address. */
  enabled: boolean;
}

export interface CreateToolCallInput {
  runId: string;
  toolName: string;
  mcpServerId: string | null;
  inputJson: string;
  outputJson: string | null;
  latencyMs: number;
  status: 'success' | 'error' | 'denied';
  error: string | null;
}

export function createMcpServersRepo<TRunResult>(db: McpDb<TRunResult>) {
  return {
    create(input: CreateMcpServerInput): string {
      const id = nanoid();
      db.insert(mcpServers)
        .values({
          id,
          companyId: input.companyId,
          name: input.name,
          transport: input.transport,
          configJson: input.configJson,
          enabled: input.enabled,
          installedAt: Date.now(),
        })
        .run();
      return id;
    },

    getById(id: string): McpServerRow | null {
      const row = db.select().from(mcpServers).where(eq(mcpServers.id, id)).get();
      return row ?? null;
    },

    list(): McpServerRow[] {
      return db.select().from(mcpServers).all();
    },

    listEnabled(): McpServerRow[] {
      return db.select().from(mcpServers).where(eq(mcpServers.enabled, true)).all();
    },

    listByCompany(companyId: string): McpServerRow[] {
      // Return global servers (companyId=null) + company-specific servers
      return db
        .select()
        .from(mcpServers)
        .where(eq(mcpServers.companyId, companyId))
        .all()
        .concat(db.select().from(mcpServers).where(isNull(mcpServers.companyId)).all());
    },

    listTemplates(): McpServerRow[] {
      return db.select().from(mcpServers).where(isNull(mcpServers.companyId)).all();
    },

    listRuntimeByCompany(companyId: string): McpServerRow[] {
      return db
        .select()
        .from(mcpServers)
        .where(eq(mcpServers.companyId, companyId))
        .all()
        .concat(
          db
            .select()
            .from(mcpServers)
            .where(isNull(mcpServers.companyId))
            .all()
            .filter((row) => row.enabled),
        );
    },

    updateEnabled(id: string, enabled: boolean): void {
      db.update(mcpServers).set({ enabled }).where(eq(mcpServers.id, id)).run();
    },

    updateHealth(id: string, lastHealth: string): void {
      db.update(mcpServers).set({ lastHealth }).where(eq(mcpServers.id, id)).run();
    },

    delete(id: string): void {
      db.delete(mcpServers).where(eq(mcpServers.id, id)).run();
    },
  };
}

export type McpServersRepo = ReturnType<typeof createMcpServersRepo>;

export function createToolCallsRepo<TRunResult>(db: McpDb<TRunResult>) {
  return {
    create(input: CreateToolCallInput): string {
      const id = nanoid();
      db.insert(toolCalls)
        .values({
          id,
          runId: input.runId,
          toolName: input.toolName,
          mcpServerId: input.mcpServerId,
          inputJson: input.inputJson,
          outputJson: input.outputJson,
          latencyMs: input.latencyMs,
          status: input.status,
          error: input.error,
          createdAt: Date.now(),
        })
        .run();
      return id;
    },

    listByRun(runId: string) {
      return db.select().from(toolCalls).where(eq(toolCalls.runId, runId)).all();
    },
  };
}

export type ToolCallsRepo = ReturnType<typeof createToolCallsRepo>;

// ---------------------------------------------------------------------------
// Default MCP server seeds
// ---------------------------------------------------------------------------

interface DefaultMcpServer {
  name: string;
  transport: 'stdio' | 'sse';
  configJson: string;
}

/**
 * Templates a workspace can add with one choice. They are global rows
 * (companyId=null) that start switched off.
 *
 * Only servers on the web belong here. A local one needs a program path, which
 * differs per machine, and an entry the person makes in the executable
 * allowlist. A template must not make either choice for them.
 */
const DEFAULT_MCP_SERVERS: DefaultMcpServer[] = [
  {
    name: 'Context7',
    transport: 'sse',
    configJson: JSON.stringify({ url: 'https://mcp.context7.com/mcp' }),
  },
];

/** What earlier versions seeded: a bare `npx`, which the host never starts. */
const RETIRED_CONFIGS = ['@upstash/context7-mcp@latest', 'supabase-mcp-server@latest'].map((pkg) =>
  JSON.stringify({ command: 'npx', args: ['-y', pkg] }),
);

/**
 * Brings the built-in templates up to date: adds the missing ones and takes
 * away retired ones nobody changed or switched on. Returns how many it added.
 */
export function seedDefaultMcpServers<TRunResult>(db: McpDb<TRunResult>): number {
  removeRetiredTemplates(db);
  const existingGlobal = new Set(
    db
      .select({ name: mcpServers.name })
      .from(mcpServers)
      .where(isNull(mcpServers.companyId))
      .all()
      .map((row) => row.name),
  );

  const missing = DEFAULT_MCP_SERVERS.filter(({ name }) => !existingGlobal.has(name));
  for (const server of missing) {
    db.insert(mcpServers)
      .values({
        ...server,
        id: nanoid(),
        companyId: null,
        enabled: false,
        installedAt: Date.now(),
      })
      .run();
  }
  return missing.length;
}

function removeRetiredTemplates<TRunResult>(db: McpDb<TRunResult>): void {
  const retired = db
    .select({ id: mcpServers.id })
    .from(mcpServers)
    .where(
      and(
        isNull(mcpServers.companyId),
        eq(mcpServers.enabled, false),
        inArray(mcpServers.configJson, RETIRED_CONFIGS),
      ),
    )
    .all()
    .map((row) => row.id);
  if (retired.length === 0) return;
  db.delete(extensions).where(inArray(extensions.runtimeRefId, retired)).run();
  db.delete(mcpServers).where(inArray(mcpServers.id, retired)).run();
}
