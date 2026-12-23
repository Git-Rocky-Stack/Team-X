import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type RuntimeCommand, runRuntimeCommand } from './runtime-command.js';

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
});
