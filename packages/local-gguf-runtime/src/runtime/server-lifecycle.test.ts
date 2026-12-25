// packages/local-gguf-runtime/src/runtime/server-lifecycle.test.ts
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createLruPool } from '../pool/lru-pool';
import { ServerLifecycleError, ServerStillRunningError, spawnServer } from './server-lifecycle';

function makeFakeProc() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    pid: number;
    kill: (sig?: string) => boolean;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.pid = 12345;
  proc.kill = vi.fn((signal?: string) => {
    if (signal === 'SIGKILL') setImmediate(() => proc.emit('exit', null, signal));
    return true;
  });
  return proc;
}

describe('spawnServer', () => {
  it('resolves to a ServerHandle once the ready-line appears', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 5000,
    });

    // Simulate ready line on stdout
    setImmediate(() => {
      fakeProc.stdout.emit('data', Buffer.from('HTTP server listening on 127.0.0.1:50000\n'));
    });

    const handle = await promise;
    expect(handle.port).toBe(50000);
    expect(handle.pid).toBe(12345);
    expect(handle.baseUrl).toBe('http://127.0.0.1:50000');
    expect(fakeSpawn).toHaveBeenCalledWith(
      '/x/server',
      expect.arrayContaining(['-m', '/m.gguf', '--port', '50000']),
      expect.any(Object),
    );
  });

  // --- b9371 readiness regression coverage (Codex CR-7 finding + S4 spike) ---
  // Real llama.cpp b9371 emits its readiness lines to STDERR (not stdout) and
  // uses `srv  llama_server: model loaded` / `server is listening on …` — NOT
  // the obsolete `HTTP server listening` string. Two independent facts, so two
  // independent regressions: (1) the ready-line union must include the b9371
  // wordings, and (2) readiness must be scanned on stderr, not only stdout.
  // Each test below fails against the pre-fix stdout-only + obsolete-regex
  // implementation, and the short readyTimeoutMs makes a miss fail fast
  // (reject) rather than hang.

  it('resolves on the b9371 `model loaded` line emitted to stderr', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 500,
    });

    setImmediate(() => {
      fakeProc.stderr.emit('data', Buffer.from('srv  llama_server: model loaded\n'));
    });

    const handle = await promise;
    expect(handle.port).toBe(50000);
    expect(handle.pid).toBe(12345);
  });

  it('resolves on the b9371 `server is listening on` line emitted to stderr', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 500,
    });

    setImmediate(() => {
      fakeProc.stderr.emit(
        'data',
        Buffer.from('srv  llama_server: server is listening on http://127.0.0.1:50000\n'),
      );
    });

    await expect(promise).resolves.toMatchObject({ port: 50000 });
  });

  it('still resolves on the legacy `HTTP server listening` line on stderr (stream-coverage compat)', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 500,
    });

    setImmediate(() => {
      fakeProc.stderr.emit('data', Buffer.from('HTTP server listening on 127.0.0.1:50000\n'));
    });

    await expect(promise).resolves.toMatchObject({ port: 50000 });
  });

  it('rejects with ServerLifecycleError(server-spawn-failed) when ready-line never arrives', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 50,
    });

    setImmediate(() => {
      fakeProc.stderr.emit('data', Buffer.from('CUDA OOM\n'));
    });

    await expect(promise).rejects.toThrowError(ServerLifecycleError);
  });

  it('rejects with server-spawn-failed when proc exits before ready', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 1000,
    });

    setImmediate(() => {
      fakeProc.stderr.emit('data', Buffer.from('failed to load model\n'));
      fakeProc.emit('exit', 1, null);
    });

    await expect(promise).rejects.toMatchObject({ error: { kind: 'server-spawn-failed' } });
  });

  it('handle.stop() sends SIGTERM and resolves on exit', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 5000,
    });
    setImmediate(() => {
      fakeProc.stdout.emit('data', Buffer.from('HTTP server listening on 127.0.0.1:50000\n'));
    });
    const handle = await promise;

    const stopPromise = handle.stop();
    setImmediate(() => fakeProc.emit('exit', 0, null));
    await stopPromise;
    expect(fakeProc.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('onCrash fires when process exits after ready (unexpected exit)', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const handle = await new Promise<Awaited<ReturnType<typeof spawnServer>>>((res) => {
      const p = spawnServer({
        binaryPath: '/x/server',
        modelPath: '/m.gguf',
        port: 50000,
        nCtx: 4096,
        nGpuLayers: 35,
        nBatch: 512,
        nThreads: 8,
        spawnFn: fakeSpawn as never,
        readyTimeoutMs: 5000,
      });
      setImmediate(() => fakeProc.stdout.emit('data', Buffer.from('HTTP server listening\n')));
      p.then(res);
    });

    const crashInfo = await new Promise<{ exitCode: number | null; stderr: string }>((resolve) => {
      handle.onCrash(resolve);
      setImmediate(() => {
        fakeProc.stderr.emit('data', Buffer.from('sigsegv\n'));
        fakeProc.emit('exit', 139, null);
      });
    });

    expect(crashInfo.exitCode).toBe(139);
    expect(crashInfo.stderr).toContain('sigsegv');
  });

  it('rejects immediately with server-spawn-failed on a spawn error (ENOENT)', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const promise = spawnServer({
      binaryPath: '/does/not/exist/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      // Long timeout: the test proves we reject on 'error' WITHOUT waiting it out.
      readyTimeoutMs: 60_000,
    });

    setImmediate(() => {
      fakeProc.emit('error', new Error('spawn /does/not/exist/server ENOENT'));
    });

    await expect(promise).rejects.toMatchObject({ error: { kind: 'server-spawn-failed' } });
    await expect(promise).rejects.toThrowError(/ENOENT/);
  });

  it('onCrash delivers a buffered crash to a subscriber that registers after the exit', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);

    const handle = await new Promise<Awaited<ReturnType<typeof spawnServer>>>((res) => {
      const p = spawnServer({
        binaryPath: '/x/server',
        modelPath: '/m.gguf',
        port: 50000,
        nCtx: 4096,
        nGpuLayers: 35,
        nBatch: 512,
        nThreads: 8,
        spawnFn: fakeSpawn as never,
        readyTimeoutMs: 5000,
      });
      setImmediate(() => fakeProc.stdout.emit('data', Buffer.from('HTTP server listening\n')));
      p.then(res);
    });

    // Crash happens BEFORE any onCrash subscriber registers.
    fakeProc.stderr.emit('data', Buffer.from('boom\n'));
    fakeProc.emit('exit', 1, null);

    // Late registration still receives the buffered crash info synchronously.
    const crashInfo = await new Promise<{ exitCode: number | null; stderr: string }>((resolve) => {
      handle.onCrash(resolve);
    });
    expect(crashInfo.exitCode).toBe(1);
    expect(crashInfo.stderr).toContain('boom');
  });

  it('returns a ServerHandle within 200 ms once the ready-line lands (perf assertion)', async () => {
    const fakeProc = makeFakeProc();
    const fakeSpawn = vi.fn().mockReturnValue(fakeProc);
    const start = performance.now();
    const promise = spawnServer({
      binaryPath: '/x/server',
      modelPath: '/m.gguf',
      port: 50000,
      nCtx: 4096,
      nGpuLayers: 35,
      nBatch: 512,
      nThreads: 8,
      spawnFn: fakeSpawn as never,
      readyTimeoutMs: 5000,
    });
    setImmediate(() => {
      fakeProc.stdout.emit('data', Buffer.from('HTTP server listening on 127.0.0.1:50000\n'));
    });
    await promise;
    // Phase 2 perf budget: stub-mode spawn resolves < 200 ms (the readiness
    // poll runs on a 50 ms interval, leaving ~4x headroom).
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('spawnServer process handling', () => {
  const OPTIONS = {
    binaryPath: '/x/server',
    modelPath: '/m.gguf',
    port: 50000,
    nCtx: 4096,
    nGpuLayers: 35,
    nBatch: 512,
    nThreads: 8,
  };

  async function startServer(overrides: { flashAttention?: boolean } = {}) {
    const proc = makeFakeProc();
    const spawnFn = vi.fn().mockReturnValue(proc);
    setImmediate(() => proc.stderr.emit('data', Buffer.from('model loaded\n')));
    const handle = await spawnServer({ ...OPTIONS, ...overrides, spawnFn: spawnFn as never });
    return { proc, handle, args: spawnFn.mock.calls[0]?.[1] as string[] };
  }

  it('fails to start when it ends right after its ready line, and starts anew the next time', async () => {
    const processes = [makeFakeProc(), makeFakeProc()];
    const spawnFn = vi.fn(() => processes[spawnFn.mock.calls.length - 1]);
    const pool = createLruPool(
      { loadModel: () => spawnServer({ ...OPTIONS, spawnFn: spawnFn as never }) },
      1,
    );
    const first = pool.acquire('model');
    setImmediate(() => {
      processes[0]?.stderr.emit('data', Buffer.from('model loaded\n'));
      processes[0]?.emit('exit', 1, null);
    });
    await expect(first).rejects.toMatchObject({
      error: { kind: 'server-spawn-failed', exitCode: 1, stderr: 'model loaded\n' },
    });
    expect(pool.getStatus().loaded).toEqual([]);

    setImmediate(() => processes[1]?.stderr.emit('data', Buffer.from('model loaded\n')));
    await expect(pool.acquire('model')).resolves.toBeDefined();
    expect(spawnFn).toHaveBeenCalledTimes(2);
  });

  it('gives --flash-attn the value b9371 requires', async () => {
    const on = await startServer({ flashAttention: true });
    expect(on.args[on.args.indexOf('--flash-attn') + 1]).toBe('on');

    const off = await startServer({ flashAttention: false });
    expect(off.args[off.args.indexOf('--flash-attn') + 1]).toBe('off');

    const auto = await startServer();
    expect(auto.args).not.toContain('--flash-attn');
  });

  it('kills a server that ignores the request to stop', async () => {
    const { proc, handle } = await startServer();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const stopped = handle.stop();
      await vi.advanceTimersByTimeAsync(4_999);
      expect(proc.kill).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await stopped;
    } finally {
      vi.useRealTimers();
    }
    expect(vi.mocked(proc.kill).mock.calls.map(([signal]) => signal)).toEqual([
      'SIGTERM',
      'SIGKILL',
    ]);
  });

  /** Runs `act` while nothing ends the process, and waits as long as it takes. */
  async function whileRefused(proc: ReturnType<typeof makeFakeProc>, act: () => Promise<unknown>) {
    const { kill } = proc;
    proc.kill = vi.fn(() => false);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const outcome = act().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(10_000);
      return await outcome;
    } finally {
      vi.useRealTimers();
      proc.kill = kill;
    }
  }

  it('says so when a process cannot be stopped, and can try again', async () => {
    const { proc, handle } = await startServer();
    let hasExited = false;
    void handle.exited.then(() => {
      hasExited = true;
    });

    const error = await whileRefused(proc, () => handle.stop());
    expect(error).toBeInstanceOf(ServerStillRunningError);
    expect(error).toMatchObject({
      server: { pid: 12345 },
      message: expect.stringMatching(/process 12345\) could not be stopped/),
    });
    expect(hasExited).toBe(false);

    await handle.stop('SIGKILL');
    await handle.exited;
  });

  it('reports a server that failed to load and cannot be stopped either', async () => {
    const proc = makeFakeProc();
    const controller = new AbortController();
    const error = await whileRefused(proc, () => {
      const starting = spawnServer({
        ...OPTIONS,
        spawnFn: vi.fn().mockReturnValue(proc) as never,
        signal: controller.signal,
      });
      controller.abort(new Error('quitting'));
      return starting;
    });
    if (!(error instanceof ServerStillRunningError)) throw error;
    await error.server.stop('SIGKILL');
    await error.server.exited;
  });

  it('kills a server that is still loading when the load is aborted', async () => {
    const proc = makeFakeProc();
    const controller = new AbortController();
    const starting = spawnServer({
      ...OPTIONS,
      spawnFn: vi.fn().mockReturnValue(proc) as never,
      signal: controller.signal,
    });
    controller.abort(new Error('quitting'));

    await expect(starting).rejects.toThrow('quitting');
    expect(proc.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('does not start a process for a load that was already aborted', async () => {
    const spawnFn = vi.fn();
    const signal = AbortSignal.abort(new Error('quitting'));
    await expect(spawnServer({ ...OPTIONS, spawnFn: spawnFn as never, signal })).rejects.toThrow(
      'quitting',
    );
    expect(spawnFn).not.toHaveBeenCalled();
  });
});
