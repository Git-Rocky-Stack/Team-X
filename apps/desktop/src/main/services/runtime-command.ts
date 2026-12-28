/** Runs the command of an external runtime: one request in, its answer out. */

import type { ChildProcess, SpawnOptionsWithoutStdio } from 'node:child_process';

import { MayStillRunError, OWN_PROCESS_GROUP, endProcessTree } from './kill-process-tree.js';

const MAX_ANSWER_CHARS = 10_000_000;
const MAX_ERROR_CHARS = 10_000;

type OutputStream = NodeJS.ReadableStream | null;

export interface SpawnedProcess {
  stdin: NodeJS.WritableStream | null;
  stdout: OutputStream;
  stderr: OutputStream;
  once(event: 'error', listener: (error: Error) => void): this;
  once(
    event: 'close',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): this;
  kill(signal?: NodeJS.Signals | number): boolean;
}

export type SpawnLike = (
  command: string,
  args?: readonly string[],
  options?: SpawnOptionsWithoutStdio,
) => SpawnedProcess;

export interface RuntimeCommand {
  command: string;
  workingDirectory: string | null;
  env: Record<string, string>;
  /** Written to the command's standard input. */
  request: string;
  signal?: AbortSignal;
  spawnFn: SpawnLike;
}

export async function runRuntimeCommand(invocation: RuntimeCommand): Promise<string> {
  const { command, workingDirectory, env, request, signal, spawnFn } = invocation;
  signal?.throwIfAborted();

  const child = spawnFn(command, [], {
    cwd: workingDirectory ?? undefined,
    env: { ...process.env, ...env },
    shell: true,
    windowsHide: true,
    ...OWN_PROCESS_GROUP,
  });

  return new Promise<string>((resolve, reject) => {
    let answer = '';
    let errors = '';

    let stopped = false;
    const stop = async (reason: unknown) => {
      if (stopped) return;
      stopped = true;
      signal?.removeEventListener('abort', onAbort);
      const isGone = await endProcessTree(child as ChildProcess);
      reject(isGone ? reason : new MayStillRunError('The runtime', reason));
    };
    const onAbort = () => void stop(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.setEncoding('utf-8');
    child.stdout?.on('data', (chunk: string) => {
      if (answer.length + chunk.length > MAX_ANSWER_CHARS) {
        void stop(new Error('The runtime sent more than 10 MB of output and was stopped.'));
        return;
      }
      answer += chunk;
    });
    child.stderr?.setEncoding('utf-8');
    child.stderr?.on('data', (chunk: string) => {
      errors = (errors + chunk).slice(-MAX_ERROR_CHARS);
    });
    child.once('error', (error) => void stop(error));
    child.once('close', (code) => {
      // A stopped command closes with a code of its own, which is not why it ended.
      if (stopped) return;
      signal?.removeEventListener('abort', onAbort);
      if (code === 0) resolve(answer);
      else reject(new Error(errors.trim() || `The runtime ended with code ${code ?? 'unknown'}.`));
    });

    // A command that ends without reading its input breaks the pipe. How it
    // ended is reported by `close`.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(request);
  });
}
