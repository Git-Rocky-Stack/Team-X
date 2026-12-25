// packages/local-gguf-runtime/src/runtime/server-lifecycle.ts
import { type ChildProcess, spawn as nodeSpawn } from 'node:child_process';
import type { LocalGgufError } from '@team-x/shared-types';

export class ServerLifecycleError extends Error {
  constructor(public readonly error: LocalGgufError) {
    super(`ServerLifecycleError: ${JSON.stringify(error)}`);
    this.name = 'ServerLifecycleError';
  }
}

export interface SpawnServerOptions {
  binaryPath: string;
  modelPath: string;
  port: number;
  nCtx: number;
  nGpuLayers: number;
  nBatch: number;
  nThreads: number;
  flashAttention?: boolean;
  mmap?: boolean;
  mlock?: boolean;
  readyTimeoutMs?: number;
  /** Aborting before the server is ready kills it and rejects with the abort reason. */
  signal?: AbortSignal;
  spawnFn?: typeof nodeSpawn;
  onLog?: (chunk: string, stream: 'stdout' | 'stderr') => void;
}

export interface ServerProcess {
  pid: number;
  /** Resolves once the process has ended. Rejects with `ServerStillRunningError` when it does not. */
  stop: (signal?: 'SIGTERM' | 'SIGKILL') => Promise<void>;
  /** Resolves when the process ends, whenever and for whatever reason. */
  exited: Promise<void>;
}

/** A server that was told to stop and killed, and has not ended. It still holds its memory. */
export class ServerStillRunningError extends Error {
  constructor(public readonly server: ServerProcess) {
    super(
      `A local model server (process ${server.pid}) could not be stopped and still takes up memory. ` +
        `End process ${server.pid} yourself, or try again.`,
    );
    this.name = 'ServerStillRunningError';
  }
}

export interface ServerHandle extends ServerProcess {
  port: number;
  baseUrl: string;
  onCrash: (cb: (info: { exitCode: number | null; stderr: string }) => void) => void;
}

const DEFAULT_READY_TIMEOUT_MS = 60_000;
/** How long a server may take to stop by itself before it is killed. */
const STOP_GRACE_MS = 5_000;
/** How long to wait for a killed process to go before giving up on it. */
const KILL_WAIT_MS = 2_000;
// Readiness-line union, validated against llama.cpp b9371 on real hardware
// (docs/spikes/2026-05-27-S4-llama-server-lifecycle.md). b9371 emits
// `srv  llama_server: model loaded` immediately followed by
// `srv  llama_server: server is listening on …` — it does NOT emit the
// historical `HTTP server listening` line. We keep all five wordings
// (first match wins) so an upstream log-line change doesn't silently break
// readiness detection. These lines arrive on STDERR (see the stderr handler).
const READY_LINE_REGEX =
  /\bmodel loaded\b|server is listening on|main: server is listening|all slots are idle|HTTP server listening/i;
// Cap the retained stderr to the most recent bytes (enough for crash
// diagnostics). llama-server streams to stderr for its entire lifetime, so an
// uncapped buffer is an unbounded heap-growth (OOM) vector in the host process.
const STDERR_RETAIN_BYTES = 65_536;

/** Follows a process from its start, so that its end is never missed. */
function followProcess(proc: ChildProcess): ServerProcess {
  let wasTold = false;
  let hasEnded = false;
  const exited = new Promise<void>((resolve) => {
    const end = () => {
      hasEnded = true;
      resolve();
    };
    proc.once('exit', end);
    // An error that no signal of ours caused means that the process never started.
    proc.once('error', () => {
      if (!wasTold) end();
    });
  });

  function kill(signal: 'SIGTERM' | 'SIGKILL'): void {
    wasTold = true;
    try {
      proc.kill(signal);
    } catch {
      // It is gone, or it cannot be killed. Its exit tells which.
    }
  }

  async function endsWithin(timeoutMs: number): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    await Promise.race([exited, timeout]);
    clearTimeout(timer);
    return hasEnded;
  }

  const server: ServerProcess = {
    pid: proc.pid ?? -1,
    exited,
    async stop(signal = 'SIGTERM') {
      if (hasEnded) return;
      kill(signal);
      if (await endsWithin(STOP_GRACE_MS)) return;
      kill('SIGKILL');
      if (await endsWithin(KILL_WAIT_MS)) return;
      throw new ServerStillRunningError(server);
    },
  };
  return server;
}

export async function spawnServer(opts: SpawnServerOptions): Promise<ServerHandle> {
  opts.signal?.throwIfAborted();
  const spawnFn = opts.spawnFn ?? nodeSpawn;
  const args = buildArgs(opts);

  const proc = spawnFn(opts.binaryPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  }) as ChildProcess;
  const server = followProcess(proc);

  let stderrBuf = '';
  let stdoutBuf = '';
  let ready = false;

  // Persistent 'error' listener so a post-ready runtime error never surfaces as
  // an unhandled 'error' event (which would crash the host process). Pre-ready
  // spawn errors are handled — and rejected — by waitForReadyOrExit below.
  proc.on('error', () => {
    /* recorded via stderr/exit; presence prevents an unhandled throw */
  });

  proc.stdout?.on('data', (d: Buffer) => {
    const s = d.toString();
    if (opts.onLog) opts.onLog(s, 'stdout');
    // Only accumulate + scan until ready: llama-server is verbose, and
    // re-testing an ever-growing buffer on every chunk is O(n²). Once the
    // ready-line is seen we stop buffering (callers stream via onLog).
    if (!ready) {
      stdoutBuf += s;
      if (READY_LINE_REGEX.test(stdoutBuf)) ready = true;
    }
  });
  proc.stderr?.on('data', (d: Buffer) => {
    const s = d.toString();
    if (opts.onLog) opts.onLog(s, 'stderr');
    // Retain only the most recent STDERR_RETAIN_BYTES (rolling tail) so a
    // long-lived, chatty server can't grow this buffer without bound. The
    // onLog callback above still receives the full, untruncated stream.
    stderrBuf += s;
    // llama.cpp b9371 logs its readiness lines (`model loaded`,
    // `server is listening on …`) to STDERR, not stdout — so readiness MUST be
    // scanned here too, not only on stdout. We test before the rolling-tail
    // slice below: pre-ready output is small (ready fires in ~1-2 s, well under
    // the cap), so testing the whole accumulated buffer safely tolerates a
    // ready line split across chunks without any O(n²) regrowth concern.
    if (!ready && READY_LINE_REGEX.test(stderrBuf)) ready = true;
    if (stderrBuf.length > STDERR_RETAIN_BYTES) {
      stderrBuf = stderrBuf.slice(-STDERR_RETAIN_BYTES);
    }
  });

  try {
    await waitForReadyOrExit(
      proc,
      () => ready,
      () => stderrBuf,
      opts.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS,
      opts.signal,
    );
  } catch (error) {
    // Too slow, or no longer wanted. A server that is still loading has nothing to finish.
    await server.stop('SIGKILL');
    throw error;
  }

  if (proc.pid === undefined) {
    throw new ServerLifecycleError({
      kind: 'server-spawn-failed',
      exitCode: null,
      stderr: stderrBuf,
    });
  }

  const crashCallbacks: Array<(info: { exitCode: number | null; stderr: string }) => void> = [];
  let stopped = false;
  // Buffer the crash so a consumer (e.g. the LRU pool) that registers onCrash
  // after a fast post-ready crash still receives it, rather than the slot
  // leaking silently.
  let pendingCrash: { exitCode: number | null; stderr: string } | undefined;

  proc.on('exit', (code) => {
    if (!stopped) {
      const info = { exitCode: code, stderr: stderrBuf };
      pendingCrash = info;
      for (const cb of crashCallbacks) cb(info);
    }
  });

  return {
    ...server,
    port: opts.port,
    baseUrl: `http://127.0.0.1:${opts.port}`,
    stop(signal) {
      stopped = true;
      return server.stop(signal);
    },
    onCrash(cb) {
      // Deliver immediately if the process already crashed before this
      // subscriber registered (race with a fast post-ready crash).
      if (pendingCrash) {
        cb(pendingCrash);
        return;
      }
      crashCallbacks.push(cb);
    },
  };
}

function buildArgs(opts: SpawnServerOptions): string[] {
  const args = [
    '-m',
    opts.modelPath,
    '--host',
    '127.0.0.1',
    '--port',
    String(opts.port),
    '-c',
    String(opts.nCtx),
    '-ngl',
    String(opts.nGpuLayers),
    '-b',
    String(opts.nBatch),
    '-t',
    String(opts.nThreads),
  ];
  if (opts.flashAttention !== undefined) {
    args.push('--flash-attn', opts.flashAttention ? 'on' : 'off');
  }
  if (opts.mmap === false) args.push('--no-mmap');
  if (opts.mlock) args.push('--mlock');
  return args;
}

/**
 * Resolves/rejects on the first of:
 *   (a) isReady() returns true → resolves
 *   (b) proc emits 'error' (e.g. ENOENT — bad binary path) → rejects immediately
 *       with the spawn error, instead of waiting out the full timeout
 *   (c) proc emits 'exit' first → rejects with server-spawn-failed, also when
 *       its ready line came just before: nobody can use a server that has ended
 *   (d) timeoutMs elapses without ready → rejects
 *   (e) `signal` aborts → rejects with the abort reason
 * The caller ends a process that is left running.
 *
 * Timer/listener-leak safety: `settle()` runs once (guarded by `settled`),
 * clears BOTH timers, and removes every listener it registered.
 */
function waitForReadyOrExit(
  proc: ChildProcess,
  isReady: () => boolean,
  stderrSnap: () => string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const rejectSpawnFailed = (exitCode: number | null, extra = '') =>
      reject(
        new ServerLifecycleError({
          kind: 'server-spawn-failed',
          exitCode,
          stderr: `${stderrSnap()}${extra}`,
        }),
      );

    const onExit = (code: number | null) => {
      settle(() => rejectSpawnFailed(code));
    };
    const onError = (err: Error) => {
      // Spawn-level failure (ENOENT, EACCES). Surface it now, don't time out.
      settle(() => rejectSpawnFailed(null, err.message));
    };
    const onAbort = () => {
      settle(() => reject(signal?.reason));
    };

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearInterval(interval);
      clearTimeout(timeoutHandle);
      proc.removeListener('exit', onExit);
      proc.removeListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };

    proc.on('exit', onExit);
    proc.on('error', onError);
    signal?.addEventListener('abort', onAbort);

    const interval = setInterval(() => {
      if (isReady()) settle(() => resolve());
    }, 50);

    const timeoutHandle = setTimeout(() => {
      settle(() => rejectSpawnFailed(null));
    }, timeoutMs);
  });
}
