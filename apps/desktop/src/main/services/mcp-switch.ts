/**
 * Switches MCP servers on and off and removes them, one change of a server at a
 * time. Connecting takes a while: without a turn, one that was switched off or
 * removed meanwhile would be running afterwards.
 */

import { HIDDEN_CHARACTERS } from '@team-x/intelligence';

import { parseRecord } from '../db/json-columns.js';
import type { McpServerRow, McpServersRepo } from '../db/repos/mcp-servers.js';

import type { McpHost } from './mcp-host.js';

export interface McpSwitchDeps {
  mcpHost: Pick<McpHost, 'getServer' | 'connectToServer' | 'disconnectServer'>;
  mcpServersRepo: Pick<McpServersRepo, 'getById' | 'updateEnabled' | 'delete'>;
}

export function createMcpSwitch({ mcpHost, mcpServersRepo }: McpSwitchDeps) {
  /** The last change of each server that is still going on. */
  const going = new Map<string, Promise<unknown>>();

  function inTurn<T>(serverId: string, change: () => Promise<T>): Promise<T> {
    const before = going.get(serverId) ?? Promise.resolve();
    const next = before.then(change, change);
    going.set(serverId, next);
    const settled = () => {
      if (going.get(serverId) === next) going.delete(serverId);
    };
    next.then(settled, settled);
    return next;
  }

  /**
   * Connects a server as switched on. The row can still say off, and the host
   * hides the tools of a server that is off.
   */
  const connect = ({ installedAt: _installedAt, transport, ...row }: McpServerRow) =>
    mcpHost.connectToServer({ ...row, transport: transport as 'stdio' | 'sse', enabled: true });

  return {
    /** Connects a server that may start by itself. It stays on when it does not answer. */
    start(serverId: string): Promise<void> {
      return inTurn(serverId, async () => {
        const row = mcpServersRepo.getById(serverId);
        if (!row) return;
        await connect(row).catch((err) => {
          console.error(`[mcp] ${row.name} was added, and does not answer:`, err);
        });
      });
    },

    /** What a person chose. One that does not answer, or cannot be saved as on, stays off. */
    set(serverId: string, enabled: boolean): Promise<McpServerRow> {
      return inTurn(serverId, async () => {
        const row = mcpServersRepo.getById(serverId);
        if (!row) throw new Error(`[ipc] mcp.toggle: server config not found: ${serverId}`);
        const connected = mcpHost.getServer(serverId)?.connected ?? false;
        if (enabled && !connected) await connect(row);
        else if (!enabled && connected) await mcpHost.disconnectServer(serverId);
        try {
          mcpServersRepo.updateEnabled(serverId, enabled);
        } catch (err) {
          await mcpHost.disconnectServer(serverId);
          throw err;
        }
        return row;
      });
    },

    /** Ends it and forgets it. Null when it was gone already. */
    remove(serverId: string): Promise<McpServerRow | null> {
      return inTurn(serverId, async () => {
        const row = mcpServersRepo.getById(serverId);
        await mcpHost.disconnectServer(serverId);
        mcpServersRepo.delete(serverId);
        return row;
      });
    },
  };
}

const HIDDEN = new RegExp(`[${HIDDEN_CHARACTERS}]`, 'gu');

/** A path can hold characters that nobody sees, or that turn the letters around. */
const withHiddenShown = (text: string) =>
  text.replace(HIDDEN, (character) => `\\u{${character.codePointAt(0)?.toString(16)}}`);

/**
 * What a server starts or reaches, for a person who decides about it: the path of
 * the program, or the host. Never the rest, because arguments, variables and
 * addresses can hold a key. Null when the setup names neither.
 */
export function mcpTarget({
  transport,
  configJson,
}: Pick<McpServerRow, 'transport' | 'configJson'>): string | null {
  const { command, url } = parseRecord(configJson) ?? {};
  if (transport === 'stdio') return typeof command === 'string' ? withHiddenShown(command) : null;
  try {
    // The host as it is asked for: without a name in front of `@`, and in plain letters.
    const { protocol, origin } = new URL(String(url));
    return /^https?:$/.test(protocol) ? origin : null;
  } catch {
    return null;
  }
}
