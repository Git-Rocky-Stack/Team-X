import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';

import { afterEach, describe, expect, it } from 'vitest';

import { OWN_PROCESS_GROUP, killProcessTree } from './kill-process-tree.js';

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

describe('killProcessTree', () => {
  const started: number[] = [];

  afterEach(() => {
    for (const pid of started.splice(0)) {
      if (isAlive(pid)) process.kill(pid, 'SIGKILL');
    }
  });

  it('ends the process and everything it started', async () => {
    const { child, grandchildPid } = await startTree();
    started.push(child.pid as number, grandchildPid);
    expect(isAlive(grandchildPid)).toBe(true);

    killProcessTree(child);
    await once(child, 'exit');

    await expect.poll(() => isAlive(grandchildPid), { timeout: 5_000 }).toBe(false);
  }, 15_000);

  it('does nothing when the process has already ended', async () => {
    const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore', windowsHide: true });
    await once(child, 'exit');
    expect(() => killProcessTree(child)).not.toThrow();
  });

  it('does nothing when the process never started', async () => {
    const child = spawn('team-x-no-such-program', [], { windowsHide: true });
    await once(child, 'error');
    expect(child.pid).toBeUndefined();
    expect(() => killProcessTree(child)).not.toThrow();
  });
});
