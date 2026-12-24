/** Runs one program for an agent: no shell, no secrets, and an end that always comes. */

import spawn from 'cross-spawn';

import {
  OWN_PROCESS_GROUP,
  endProcessTree,
  mayStillRun,
  withWarning,
} from '../../services/kill-process-tree.js';
import { scrubEnv } from '../../services/mcp-security.js';

export const DEFAULT_TIMEOUT_MS = 30_000;
export const MAX_TIMEOUT_MS = 600_000;

const STDOUT_LIMIT = 50_000;
const STDERR_LIMIT = 10_000;
/** Where build tools and package managers look for themselves. None of these holds a secret. */
const TOOLCHAIN_ENV_KEYS = [
  'APPDATA',
  'LOCALAPPDATA',
  'PATHEXT',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'SHELL',
  'TZ',
];

export interface Command {
  /** How messages refer to it, at the start of a sentence. */
  label: string;
  file: string;
  args: string[];
  cwd: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface CommandResult {
  success: boolean;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  error?: string;
  /** Set when the command was stopped and nobody can say that it is gone. */
  warning?: string;
}

export function runCommand(command: Command): Promise<CommandResult> {
  const { label, file, args, cwd, signal } = command;
  const timeoutMs = allowedTimeout(command.timeoutMs);
  const output = { stdout: '', stderr: '' };
  const failed = (error: string, exitCode: number | null = null): CommandResult => ({
    success: false,
    ...output,
    exitCode,
    error,
  });
  if (signal?.aborted) return Promise.resolve(failed('The run was stopped.'));

  return new Promise((resolve) => {
    const child = spawn(file, args, {
      cwd,
      env: commandEnv(),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...OWN_PROCESS_GROUP,
    });

    let isStopping = false;
    const stopListening = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    /** The end of a command that was not stopped. One that was reports why, not its exit code. */
    const finish = (result: CommandResult) => {
      if (isStopping) return;
      stopListening();
      resolve(result);
    };
    const stop = async (reason: string, reasonOnceGone = reason) => {
      isStopping = true;
      stopListening();
      if (await endProcessTree(child)) {
        resolve(failed(reasonOnceGone));
        return;
      }
      const warning = mayStillRun(label);
      resolve({ ...failed(withWarning(reason, warning)), warning });
    };
    const onAbort = () => void stop('The run was stopped.');
    const tooLong = `${label} took longer than ${timeoutMs / 1000} seconds`;
    const timer = setTimeout(() => void stop(tooLong, `${tooLong} and was ended.`), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });

    // Read to the end even past the limit: a full pipe would stall the program.
    child.stdout?.setEncoding('utf-8').on('data', (chunk: string) => {
      output.stdout = (output.stdout + chunk).slice(0, STDOUT_LIMIT);
    });
    child.stderr?.setEncoding('utf-8').on('data', (chunk: string) => {
      output.stderr = (output.stderr + chunk).slice(0, STDERR_LIMIT);
    });
    child.on('error', (err) => finish(failed(`${label} could not be started: ${err.message}`)));
    child.on('close', (code) => {
      if (code === 0) finish({ success: true, ...output, exitCode: 0 });
      else finish(failed(`${label} exited with code ${code ?? 1}`, code ?? 1));
    });
  });
}

function allowedTimeout(requested: number | undefined): number {
  if (typeof requested !== 'number' || !(requested > 0)) return DEFAULT_TIMEOUT_MS;
  return Math.min(requested, MAX_TIMEOUT_MS);
}

function commandEnv(): Record<string, string> {
  const toolchain = TOOLCHAIN_ENV_KEYS.flatMap((key) => {
    const value = process.env[key];
    return value ? [[key, value] as const] : [];
  });
  return scrubEnv(Object.fromEntries(toolchain));
}
