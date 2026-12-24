import { DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS } from './command-runner.js';
import type { ExecutionTool } from './execution-tool.js';
import type { TurnCommands } from './turn-commands.js';
import type { Workspace } from './workspace.js';

interface ShellArgs {
  command: string;
  args?: string[];
  cwd?: string;
  timeoutMs?: number;
}

export function buildShellTool(
  openWorkspace: () => Promise<Workspace>,
  commands: TurnCommands,
): ExecutionTool<ShellArgs> {
  return {
    name: 'shell',
    description:
      'Execute a shell command within your workspace. Returns stdout, stderr, ' +
      'and exit code. Use this to run tests, build, install dependencies, ' +
      'or invoke build scripts. Commands run inside your isolated workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'The command to execute (e.g. "npm", "git", "python").',
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Command arguments.',
        },
        cwd: {
          type: 'string',
          description: 'Working directory relative to your workspace.',
        },
        timeoutMs: {
          type: 'number',
          description: `Max execution time in milliseconds (default ${DEFAULT_TIMEOUT_MS}, at most ${MAX_TIMEOUT_MS}).`,
        },
      },
      required: ['command'],
    },
    capabilities: ['shell'],
    capabilityFor: () => 'shell',
    async execute(args, { abortSignal }) {
      const { safePath: cwd } = await (await openWorkspace()).open(args.cwd ?? '.');
      return commands.run({
        label: 'The command',
        file: args.command,
        args: args.args ?? [],
        cwd,
        timeoutMs: args.timeoutMs,
        signal: abortSignal,
      });
    },
  };
}

interface GitArgs {
  subcommand: string;
  args?: string[];
  cwd?: string;
}

export function buildGitTool(
  openWorkspace: () => Promise<Workspace>,
  commands: TurnCommands,
): ExecutionTool<GitArgs> {
  return {
    name: 'git',
    description:
      'Run git commands within your workspace. Common subcommands: status, log, ' +
      'diff, branch, checkout, commit, push, pull, clone, init. ' +
      'Returns stdout/stderr from git.',
    inputSchema: {
      type: 'object',
      properties: {
        subcommand: {
          type: 'string',
          description: 'The git subcommand (e.g. "status", "commit", "push").',
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Additional arguments for the subcommand.',
        },
        cwd: {
          type: 'string',
          description: 'Working directory relative to your workspace.',
        },
      },
      required: ['subcommand'],
    },
    // Git runs hooks, aliases and external helpers, so it can start any program.
    capabilities: ['shell'],
    capabilityFor: () => 'shell',
    async execute(args, { abortSignal }) {
      const { safePath: cwd } = await (await openWorkspace()).open(args.cwd ?? '.');
      return commands.run({
        label: 'git',
        file: 'git',
        args: [args.subcommand, ...(args.args ?? [])],
        cwd,
        signal: abortSignal,
      });
    },
  };
}
