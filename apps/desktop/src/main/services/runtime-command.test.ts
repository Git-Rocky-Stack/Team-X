import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { endProcessTree } from './kill-process-tree.js';
import { type RuntimeCommand, runRuntimeCommand } from './runtime-command.js';

vi.mock('./kill-process-tree.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./kill-process-tree.js')>();
  return { ...real, endProcessTree: vi.fn(real.endProcessTree) };
});

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('the command of an external runtime', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'runtime-command-'));
  });
  // On Windows a command that was just ended can hold its folder for a few seconds.
  afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  async function run(script: string, options: Partial<RuntimeCommand> = {}): Promise<string> {
    await writeFile(join(dir, 'runtime.cjs'), script);
    return runRuntimeCommand({
      command: `"${process.execPath}" runtime.cjs`,
      workingDirectory: dir,
      env: {},
      request: 'request',
      spawnFn: spawn,
      ...options,
    });
  }

  it('returns what the command answers to its request', async () => {
    const echo = "process.stdin.on('data', (data) => process.stdout.write('got ' + data))";
    await expect(run(echo, { request: 'héllo' })).resolves.toBe('got héllo');
  });

  it('survives a command that ends without reading a long request', async () => {
    await expect(run('process.exit(0)', { request: 'x'.repeat(5_000_000) })).resolves.toBe('');
    await expect(
      run("console.error('no license'); process.exitCode = 3", { request: 'x'.repeat(5_000_000) }),
    ).rejects.toThrow('no license');
  });

  it('ends a command that never stops writing', async () => {
    const flood = "const s = 'x'.repeat(1e6); (function go() { process.stdout.write(s, go); })()";
    await expect(run(flood)).rejects.toThrow(/more than 10 MB/);
  });

  it('ends everything the command started when the turn is stopped', async () => {
    const stop = new AbortController();
    const pidFile = join(dir, 'pid');
    const answer = run(
      `require('node:fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)`,
      { signal: stop.signal },
    );
    const pid = await vi.waitFor(
      async () => Number((await readFile(pidFile, 'utf-8')) || Number.NaN),
      {
        timeout: 10_000,
      },
    );
    // The command runs in a shell, so this is a grandchild.
    expect(isRunning(pid)).toBe(true);

    stop.abort(new Error('stopped'));

    await expect(answer).rejects.toThrow('stopped');
    await vi.waitFor(() => expect(isRunning(pid)).toBe(false), { timeout: 10_000 });
  });

  it('is not over before the command is, and says when that is uncertain', async () => {
    let confirm: (gone: boolean) => void = () => undefined;
    vi.mocked(endProcessTree).mockReturnValueOnce(
      new Promise((resolve) => {
        confirm = resolve;
      }),
    );
    const stop = new AbortController();
    const settled = vi.fn();
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn(),
    });
    const answer = run('', { signal: stop.signal, spawnFn: () => child as never });
    const failure = answer.catch((err: Error) => err);
    void failure.then(settled);
    await vi.waitFor(() => expect(child.listenerCount('close')).toBe(1));

    const reason = new Error('stopped');
    stop.abort(reason);
    // A program that is being ended closes with a code of its own. That is not why it ended.
    child.emit('close', 1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(settled).not.toHaveBeenCalled();

    confirm(false);
    expect(await failure).toMatchObject({
      message: expect.stringMatching(
        /The runtime was told to end, but it or something it started may still be running\.$/,
      ),
      cause: reason,
    });
  });
});
