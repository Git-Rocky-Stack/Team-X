/** Ends a child process together with everything it started, and finds out whether that worked. */

import { type ChildProcess, execFile } from 'node:child_process';
import { join } from 'node:path';

const isWindows = process.platform === 'win32';

/**
 * Spread into the options of any `spawn` that `endProcessTree` may have to end.
 * Off Windows only a process group can be ended as a whole. On Windows a
 * detached child would get a console window of its own, and taskkill needs none.
 */
export const OWN_PROCESS_GROUP = { detached: !isWindows } as const;

/** Ending a tree takes about a second. Whoever stopped a turn is waiting for it. */
const CONFIRM_WITHIN_MS = 5_000;

/** What `taskkill` answers when there is no such process. */
const TASKKILL_NOT_FOUND = 128;

export function mayStillRun(subject: string): string {
  return `${subject} was told to end, but it or something it started may still be running.`;
}

export const withWarning = (reason: string, warning: string) =>
  `${reason.replace(/\.?$/, '.')} ${warning}`;

/** A program was stopped for `cause`, and nobody can say that it is gone. */
export class MayStillRunError extends Error {
  readonly warning: string;

  constructor(subject: string, cause: unknown) {
    const warning = mayStillRun(subject);
    super(cause instanceof Error ? withWarning(cause.message, warning) : warning, { cause });
    this.name = 'MayStillRunError';
    this.warning = warning;
  }
}

/**
 * Resolves to true once the process and what it started are gone, or to false
 * when that could not be confirmed in time. It never rejects.
 */
export async function endProcessTree(
  child: ChildProcess,
  { signalTree = signalProcessTree, withinMs = CONFIRM_WITHIN_MS } = {},
): Promise<boolean> {
  if (child.pid === undefined || isOver(child)) return true;

  // A system that refuses to end a process reports it here, and Node ends the
  // app over an error that nobody listens to.
  child.on('error', () => undefined);

  // `close` comes when nothing holds the output any more. `exit` can come long before that.
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const ended = signalTree(child).then(async (isSignalled) => {
    if (!isSignalled) child.kill('SIGKILL');
    // Waiting would not tell what became of something that is out of reach.
    if (!isSignalled && hasExited(child)) return false;
    await closed;
    return isSignalled;
  });

  let timer: NodeJS.Timeout | undefined;
  const outOfTime = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
      child.kill('SIGKILL');
    }, withinMs);
  });
  return Promise.race([ended, outOfTime]).finally(() => clearTimeout(timer));
}

const hasExited = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

const isOver = (child: ChildProcess) =>
  hasExited(child) && child.stdio.every((stream) => !stream || stream.destroyed);

/** Resolves to whether all of the tree was told to end. */
async function signalProcessTree(child: ChildProcess): Promise<boolean> {
  const pid = child.pid as number;
  if (!isWindows) {
    try {
      process.kill(-pid, 'SIGKILL');
      return true;
    } catch (err) {
      // No such group: all of it ended in the meantime.
      return (err as NodeJS.ErrnoException).code === 'ESRCH';
    }
  }

  // Its number may already belong to another program, and what it started is known only by its parent.
  if (hasExited(child)) return false;
  // By full path: a `taskkill` found through PATH could be anyone's.
  const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
  return new Promise((resolve) => {
    execFile(taskkill, ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (error) =>
      resolve(error === null || error.code === TASKKILL_NOT_FOUND),
    );
  });
}
