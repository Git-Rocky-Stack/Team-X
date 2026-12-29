/**
 * The built-in tools that act on this machine or the network, held to the same
 * rules as the tools of a connected server: what an employee may not do is not
 * offered, and is refused again when a call asks for it.
 */

import type { ToolSpec } from '@team-x/provider-router';

import {
  type ToolAccess,
  type ToolCapability,
  notAllowedMessage,
  toolRefusal,
} from '../services/tool-permissions.js';

import { buildBrowseTool } from './execution/browse-tool.js';
import { buildGitTool, buildShellTool } from './execution/command-tools.js';
import { type DocumentVault, buildCreateDocumentTool } from './execution/document-tool.js';
import { type ExecutionTool, type ToolCallOptions, errorText } from './execution/execution-tool.js';
import { buildFilesystemTool } from './execution/filesystem-tool.js';
import { type TurnCommands, createTurnCommands } from './execution/turn-commands.js';
import { type WorkspaceDeps, openWorkspace } from './execution/workspace.js';

export interface ExecutionToolDeps extends WorkspaceDeps {
  companyId?: string;
  vault?: DocumentVault;
  /** Whoever runs the turn passes these, to end what still runs with it. */
  commands?: TurnCommands;
}

export function buildExecutionTools(deps: ExecutionToolDeps, access: ToolAccess): ToolSpec[] {
  const workspace = () => openWorkspace(deps, access.isPathAllowed);
  const { commands = createTurnCommands() } = deps;
  return [
    ...allowed(buildFilesystemTool(workspace), access),
    ...allowed(buildCreateDocumentTool({ ...deps, openWorkspace: workspace }), access),
    ...allowed(buildShellTool(workspace, commands), access),
    ...allowed(buildGitTool(workspace, commands), access),
    ...(access.isLocalOnly() ? [] : allowed(buildBrowseTool(access.isLocalOnly), access)),
  ];
}

const CAPABILITY_ACTIONS: Record<ToolCapability, string> = {
  'filesystem.read': 'read files',
  'filesystem.write': 'write files',
  shell: 'run shell commands',
  network: 'open web pages',
};

/** The tool with its rules enforced on every call, or nothing when no call could pass. */
function allowed<Args>(tool: ExecutionTool<Args>, access: ToolAccess): ToolSpec[] {
  const { name, description, inputSchema } = tool;
  const isRefused = (capability: ToolCapability) =>
    toolRefusal({ toolName: name, capability }, access) !== null;
  if (tool.capabilities.every(isRefused)) return [];

  const execute = async (args: Args, options: ToolCallOptions = {}): Promise<unknown> => {
    const capability = tool.capabilityFor(args);
    if (isRefused(capability)) {
      return { success: false, error: notAllowedMessage(CAPABILITY_ACTIONS[capability]) };
    }
    try {
      return await tool.execute(args, options);
    } catch (err) {
      // Returned, not thrown: a tool that throws ends the turn before the model can read why.
      return { success: false, error: errorText(err) };
    }
  };
  return [{ name, description, inputSchema, execute }];
}
