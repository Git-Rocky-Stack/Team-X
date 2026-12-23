/** Ends a child process together with everything it started. */

import { type ChildProcess, execFile } from 'node:child_process';
import { join } from 'node:path';

const isWindows = process.platform === 'win32';

/**
 * Spread into the options of any `spawn` that `killProcessTree` may have to end.
 * Off Windows only a process group can be ended as a whole. On Windows a
 * detached child would get a console window of its own, and taskkill needs none.
 */
export const OWN_PROCESS_GROUP = { detached: !isWindows } as const;

export function killProcessTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;

  if (isWindows) {
    // By full path: a `taskkill` found through PATH could be anyone's.
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, (error) => {
      if (error) child.kill();
    });
    return;
  }

  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // Not the leader of a group, so it is the only process we can name.
    child.kill('SIGKILL');
  }
}
