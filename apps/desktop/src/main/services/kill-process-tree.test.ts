import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OWN_PROCESS_GROUP, endProcessTree } from './kill-process-tree.js';

const IDLE = 'setInterval(() => {}, 1000)';

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A child that starts its own child, prints that pid, and waits. */
async function startTree(): Promise<{ child: ChildProcess; grandchildPid: number }> {
  const script = `
    const { spawn } = require('node:child_process');
    const inner = spawn(process.execPath, ['-e', ${JSON.stringify(IDLE)}], { stdio: 'ignore' });
    console.log(inner.pid);
    ${IDLE};
  `;
  const child = spawn(process.execPath, ['-e', script], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
    ...OWN_PROCESS_GROUP,
  });
  const [chunk] = (await once(child.stdout as NodeJS.ReadableStream, 'data')) as [Buffer];
  return { child, grandchildPid: Number(String(chunk).trim()) };
}

describe('endProcessTree', () => {
  const started: number[] = [];

  afterEach(() => {
    for (const pid of started.splice(0)) {
      if (isAlive(pid)) process.kill(pid, 'SIGKILL');
    }
  });

  it('ends the process and everything it started, and says so once they are gone', async () => {
    const { child, grandchildPid } = await startTree();
    started.push(child.pid as number, grandchildPid);
    expect(isAlive(grandchildPid)).toBe(true);

    await expect(endProcessTree(child)).resolves.toBe(true);

    expect(child.exitCode ?? child.signalCode).not.toBeNull();
    await expect.poll(() => isAlive(grandchildPid), { timeout: 5_000 }).toBe(false);
  }, 15_000);

  it('has nothing to end when the process is already over', async () => {
    const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore', windowsHide: true });
    await once(child, 'close');
    await expect(endProcessTree(child)).resolves.toBe(true);
  });

  it('has nothing to end when the process never started', async () => {
    const child = spawn('team-x-no-such-program', [], { windowsHide: true });
    await once(child, 'error');
    expect(child.pid).toBeUndefined();
    await expect(endProcessTree(child)).resolves.toBe(true);
  });

  it('does not vouch for what a program left running behind it', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `const inner = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(IDLE)}], { stdio: ['ignore', 'inherit', 'ignore'], windowsHide: true, detached: process.platform === 'win32' });
         console.log(inner.pid);
         inner.unref();`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, ...OWN_PROCESS_GROUP },
    );
    const exited = once(child, 'exit');
    const [chunk] = (await once(child.stdout as NodeJS.ReadableStream, 'data')) as [Buffer];
    const leftBehind = Number(String(chunk).trim());
    started.push(leftBehind);
    await exited;

    // Windows cannot find it without its parent. Elsewhere the group still names it.
    const isWindows = process.platform === 'win32';
    const asked = performance.now();
    await expect(endProcessTree(child)).resolves.toBe(!isWindows);
    // Nothing could still confirm it, so nobody is kept waiting for the five seconds.
    expect(performance.now() - asked).toBeLessThan(3_000);
    if (!isWindows) await expect.poll(() => isAlive(leftBehind)).toBe(false);
  }, 15_000);
});

describe('waiting for the end of a process', () => {
  class FakeChild extends EventEmitter {
    pid = 4_999_996;
    exitCode: number | null = null;
    signalCode: string | null = null;
    stdio = [];
    kill = vi.fn(() => true);
    close() {
      this.exitCode = 1;
      this.emit('exit', 1);
      this.emit('close', 1);
    }
  }

  function end(signalTree: () => Promise<boolean>) {
    const child = new FakeChild();
    const settled = vi.fn();
    void endProcessTree(child as unknown as ChildProcess, { signalTree, withinMs: 5_000 }).then(
      settled,
    );
    return { child, settled };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is not over when the system was only asked to end it', async () => {
    const { child, settled } = end(async () => true);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(settled).not.toHaveBeenCalled();

    child.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a process that does not end', async () => {
    const { child, settled } = end(async () => true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(settled).toHaveBeenCalledWith(false);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('gives up as well when the system refuses to end it', async () => {
    const { child, settled } = end(async () => true);
    child.kill.mockImplementation(() => !child.emit('error', new Error('EPERM')));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(settled).toHaveBeenCalledWith(false);
  });

  it('gives up when the system never answers', async () => {
    const { child, settled } = end(() => new Promise(() => undefined));
    child.close();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(settled).toHaveBeenCalledWith(false);
  });

  it('ends at least the process itself when its tree could not be ended', async () => {
    const { child, settled } = end(async () => false);
    await vi.advanceTimersByTimeAsync(0);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    child.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith(false);
  });
});
