// packages/local-gguf-runtime/src/pool/lru-pool.test.ts
import { describe, expect, it, vi } from 'vitest';
import { type ServerHandle, ServerStillRunningError } from '../runtime/server-lifecycle';
import { LruPoolError, createLruPool } from './lru-pool';

// ---------------------------------------------------------------------------
// Fake ServerHandle factory
// ---------------------------------------------------------------------------

function makeFakeHandle(port = 9000): ServerHandle {
  return {
    port,
    pid: port * 10,
    baseUrl: `http://127.0.0.1:${port}`,
    stop: vi.fn().mockResolvedValue(undefined),
    exited: new Promise(() => undefined),
    onCrash: vi.fn(),
  };
}

// ---------------------------------------------------------------------------
// Test-level loadModel factory
// ---------------------------------------------------------------------------

function makeLoadModel(handleFactory: (modelId: string) => ServerHandle) {
  return vi.fn().mockImplementation((id: string) => Promise.resolve(handleFactory(id)));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('createLruPool', () => {
  it('throws a plain Error when initialMax < 1', () => {
    const deps = { loadModel: makeLoadModel(() => makeFakeHandle()) };
    expect(() => createLruPool(deps, 0)).toThrow('maxConcurrent must be at least 1');
    expect(() => createLruPool(deps, -1)).toThrow('maxConcurrent must be at least 1');
  });

  it('creates a pool successfully when initialMax ≥ 1', () => {
    const deps = { loadModel: makeLoadModel(() => makeFakeHandle()) };
    const pool = createLruPool(deps, 1);
    expect(pool).toBeDefined();
    expect(typeof pool.acquire).toBe('function');
    expect(typeof pool.release).toBe('function');
    expect(typeof pool.setMaxConcurrent).toBe('function');
    expect(typeof pool.getStatus).toBe('function');
    expect(typeof pool.shutdownAll).toBe('function');
  });
});

describe('LruPool.acquire', () => {
  it('acquire-empty: calls loadModel and returns the handle', async () => {
    const handle = makeFakeHandle(8001);
    const loadModel = vi.fn().mockResolvedValue(handle);
    const pool = createLruPool({ loadModel }, 2);

    const result = await pool.acquire('model-a');

    expect(loadModel).toHaveBeenCalledOnce();
    expect(loadModel).toHaveBeenCalledWith('model-a', expect.any(AbortSignal));
    expect(result).toBe(handle);
  });

  it('acquire-cached: returns cached handle without calling loadModel again', async () => {
    const handle = makeFakeHandle(8002);
    const loadModel = vi.fn().mockResolvedValue(handle);
    const pool = createLruPool({ loadModel }, 2);

    const first = await pool.acquire('model-b');
    const second = await pool.acquire('model-b');

    expect(loadModel).toHaveBeenCalledOnce();
    expect(first).toBe(handle);
    expect(second).toBe(handle);
  });

  it('acquire-cached: bumps lastAccessedAt on re-access', async () => {
    const handle = makeFakeHandle(8003);
    const loadModel = vi.fn().mockResolvedValue(handle);
    const pool = createLruPool({ loadModel }, 2);

    await pool.acquire('model-c');
    const accessBefore = pool.getStatus().loaded[0]?.lastAccessedAt ?? Number.NaN;

    // Small delay to ensure timestamp differs
    await new Promise((r) => setTimeout(r, 5));

    await pool.acquire('model-c');
    expect(pool.getStatus().loaded[0]?.lastAccessedAt).toBeGreaterThan(accessBefore);
  });

  it('eviction-on-full: evicts the oldest model when pool is at maxConcurrent', async () => {
    let portCounter = 9000;
    const handles: Record<string, ServerHandle> = {};

    const loadModel = vi.fn().mockImplementation((id: string) => {
      const h = makeFakeHandle(portCounter++);
      handles[id] = h;
      return Promise.resolve(h);
    });

    const pool = createLruPool({ loadModel }, 2);

    // Acquire model-a (oldest), then model-b
    await pool.acquire('model-a');
    await new Promise((r) => setTimeout(r, 5));
    await pool.acquire('model-b');

    // Pool is now full (max=2). Acquiring model-c should evict model-a (oldest lastAccessed)
    await pool.acquire('model-c');

    expect(handles['model-a']?.stop).toHaveBeenCalledOnce();
    expect(handles['model-b']?.stop).not.toHaveBeenCalled();

    const { loaded } = pool.getStatus();
    const ids = loaded.map((e) => e.modelId);
    expect(ids).toContain('model-b');
    expect(ids).toContain('model-c');
    expect(ids).not.toContain('model-a');
  });

  it('eviction-on-full: re-accessing a model bumps it to most-recently-used (protects from eviction)', async () => {
    let portCounter = 9100;
    const handles: Record<string, ServerHandle> = {};

    const loadModel = vi.fn().mockImplementation((id: string) => {
      const h = makeFakeHandle(portCounter++);
      handles[id] = h;
      return Promise.resolve(h);
    });

    const pool = createLruPool({ loadModel }, 2);

    await pool.acquire('model-a');
    await new Promise((r) => setTimeout(r, 5));
    await pool.acquire('model-b');

    // Re-access model-a to make model-b the oldest
    await new Promise((r) => setTimeout(r, 5));
    await pool.acquire('model-a');

    // Acquiring model-c should evict model-b (oldest after the re-access)
    await pool.acquire('model-c');

    expect(handles['model-b']?.stop).toHaveBeenCalledOnce();
    expect(handles['model-a']?.stop).not.toHaveBeenCalled();
  });

  it('in-flight dedup: two concurrent acquire(sameId) share one loadModel call', async () => {
    const handle = makeFakeHandle(8888);
    let resolveLoad: ((h: ServerHandle) => void) | undefined;

    const loadModel = vi.fn().mockImplementation(
      () =>
        new Promise<ServerHandle>((res) => {
          resolveLoad = res;
        }),
    );

    const pool = createLruPool({ loadModel }, 2);

    // Fire two acquires simultaneously — neither awaited yet
    const p1 = pool.acquire('model-dedup');
    const p2 = pool.acquire('model-dedup');

    // Flush microtasks so the gated load reaches loadModel and assigns resolveLoad.
    await new Promise((r) => setTimeout(r, 0));

    // Resolve the single in-flight load (only one loadModel call was made)
    expect(resolveLoad).toBeDefined();
    resolveLoad?.(handle);

    const [r1, r2] = await Promise.all([p1, p2]);

    expect(loadModel).toHaveBeenCalledOnce();
    expect(r1).toBe(handle);
    expect(r2).toBe(handle);
  });
});

describe('LruPool.release', () => {
  it('stops the handle and removes the entry from the pool', async () => {
    const handle = makeFakeHandle(7001);
    const loadModel = vi.fn().mockResolvedValue(handle);
    const pool = createLruPool({ loadModel }, 2);

    await pool.acquire('model-rel');
    expect(pool.getStatus().loaded).toHaveLength(1);

    await pool.release('model-rel');

    expect(handle.stop).toHaveBeenCalledOnce();
    expect(pool.getStatus().loaded).toHaveLength(0);
  });

  it('is a no-op when the model is not in the pool', async () => {
    const loadModel = vi.fn();
    const pool = createLruPool({ loadModel }, 2);

    // Should not throw
    await expect(pool.release('nonexistent')).resolves.toBeUndefined();
    expect(loadModel).not.toHaveBeenCalled();
  });
});

describe('LruPool.setMaxConcurrent', () => {
  it('throws LruPoolError({ kind: "pool-full" }) when n < 1', async () => {
    const pool = createLruPool({ loadModel: vi.fn() }, 2);

    await expect(pool.setMaxConcurrent(0)).rejects.toBeInstanceOf(LruPoolError);
    await expect(pool.setMaxConcurrent(-1)).rejects.toBeInstanceOf(LruPoolError);

    try {
      await pool.setMaxConcurrent(0);
    } catch (e) {
      expect(e).toBeInstanceOf(LruPoolError);
      const err = e as LruPoolError;
      expect(err.error.kind).toBe('pool-full');
      // Confirm the shape: pool-full has current + max
      expect('current' in err.error).toBe(true);
      expect('max' in err.error).toBe(true);
    }
  });

  it('shrink-evicts: evicts excess entries when max is reduced below current loaded count', async () => {
    let portCounter = 6000;
    const handles: Record<string, ServerHandle> = {};

    const loadModel = vi.fn().mockImplementation((id: string) => {
      const h = makeFakeHandle(portCounter++);
      handles[id] = h;
      return Promise.resolve(h);
    });

    const pool = createLruPool({ loadModel }, 3);

    // Load 3 models in LRU order: model-x (oldest) → model-y → model-z (newest)
    await pool.acquire('model-x');
    await new Promise((r) => setTimeout(r, 5));
    await pool.acquire('model-y');
    await new Promise((r) => setTimeout(r, 5));
    await pool.acquire('model-z');

    expect(pool.getStatus().loaded).toHaveLength(3);

    // Shrink to 1 → should evict 2 oldest (model-x, model-y)
    await pool.setMaxConcurrent(1);

    expect(pool.getStatus().maxConcurrent).toBe(1);
    expect(pool.getStatus().loaded).toHaveLength(1);
    expect(pool.getStatus().loaded[0]?.modelId).toBe('model-z');

    expect(handles['model-x']?.stop).toHaveBeenCalledOnce();
    expect(handles['model-y']?.stop).toHaveBeenCalledOnce();
    expect(handles['model-z']?.stop).not.toHaveBeenCalled();
  });

  it('increase to larger value: no evictions occur', async () => {
    const handle = makeFakeHandle(5001);
    const loadModel = vi.fn().mockResolvedValue(handle);
    const pool = createLruPool({ loadModel }, 1);

    await pool.acquire('model-grow');
    await pool.setMaxConcurrent(5);

    expect(pool.getStatus().maxConcurrent).toBe(5);
    expect(handle.stop).not.toHaveBeenCalled();
  });
});

describe('LruPool.getStatus', () => {
  it('returns correct snapshot of loaded entries and maxConcurrent', async () => {
    let portCounter = 4000;
    const loadModel = vi.fn().mockImplementation((_id: string) => {
      const h = makeFakeHandle(portCounter++);
      return Promise.resolve(h);
    });

    const pool = createLruPool({ loadModel }, 3);
    const before = pool.getStatus();
    expect(before.loaded).toHaveLength(0);
    expect(before.maxConcurrent).toBe(3);

    await pool.acquire('model-snap-a');
    await pool.acquire('model-snap-b');

    const { loaded, maxConcurrent } = pool.getStatus();
    expect(maxConcurrent).toBe(3);
    expect(loaded).toHaveLength(2);

    const ids = loaded.map((e) => e.modelId);
    expect(ids).toContain('model-snap-a');
    expect(ids).toContain('model-snap-b');

    // Each entry has the expected shape
    for (const entry of loaded) {
      expect(typeof entry.modelId).toBe('string');
      expect(entry.handle).toBeDefined();
      expect(typeof entry.loadedAt).toBe('number');
      expect(typeof entry.lastAccessedAt).toBe('number');
    }
  });

  it('returns a shallow copy of entries (mutations do not affect internal state)', async () => {
    const handle = makeFakeHandle(3500);
    const loadModel = vi.fn().mockResolvedValue(handle);
    const pool = createLruPool({ loadModel }, 2);

    await pool.acquire('model-copy');
    const { loaded } = pool.getStatus();
    // Mutate the returned array
    loaded.pop();

    // Internal state must be unaffected
    expect(pool.getStatus().loaded).toHaveLength(1);
  });
});

describe('LruPool.shutdownAll', () => {
  it('stops all loaded handles and clears the pool', async () => {
    let portCounter = 2000;
    const handles: Record<string, ServerHandle> = {};

    const loadModel = vi.fn().mockImplementation((id: string) => {
      const h = makeFakeHandle(portCounter++);
      handles[id] = h;
      return Promise.resolve(h);
    });

    const pool = createLruPool({ loadModel }, 3);

    await pool.acquire('model-sd-a');
    await pool.acquire('model-sd-b');
    await pool.acquire('model-sd-c');

    expect(pool.getStatus().loaded).toHaveLength(3);

    await pool.shutdownAll();

    expect(handles['model-sd-a']?.stop).toHaveBeenCalledOnce();
    expect(handles['model-sd-b']?.stop).toHaveBeenCalledOnce();
    expect(handles['model-sd-c']?.stop).toHaveBeenCalledOnce();
    expect(pool.getStatus().loaded).toHaveLength(0);
  });

  it('is safe to call on an empty pool', async () => {
    const pool = createLruPool({ loadModel: vi.fn() }, 2);
    await expect(pool.shutdownAll()).resolves.toBeUndefined();
  });

  it('swallows individual stop errors and still clears', async () => {
    const handle = makeFakeHandle(1999);
    (handle.stop as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('crash'));
    const loadModel = vi.fn().mockResolvedValue(handle);
    const pool = createLruPool({ loadModel }, 2);

    await pool.acquire('model-crash');
    await expect(pool.shutdownAll()).resolves.toBeUndefined();
    expect(pool.getStatus().loaded).toHaveLength(0);
  });
});

describe('LruPool concurrency', () => {
  it('concurrent acquires for different models never exceed maxConcurrent (default 1)', async () => {
    const handles: Record<string, ServerHandle> = {
      A: makeFakeHandle(7001),
      B: makeFakeHandle(7002),
    };
    const loadModel = vi.fn().mockImplementation((id: string) => Promise.resolve(handles[id]));
    const pool = createLruPool({ loadModel }, 1);

    // Fire both concurrently — same tick, no await between them. The serialized
    // load gate must enforce max=1: A loads, then B evicts A before loading.
    const [hA, hB] = await Promise.all([pool.acquire('A'), pool.acquire('B')]);

    expect(hA).toBe(handles.A);
    expect(hB).toBe(handles.B);
    expect(handles.A?.stop).toHaveBeenCalledOnce(); // A evicted to make room for B
    const status = pool.getStatus();
    expect(status.loaded).toHaveLength(1); // never two at once
    expect(status.loaded[0]?.modelId).toBe('B');
  });

  it('release during an in-flight load stops the handle and does not leak the entry', async () => {
    const handle = makeFakeHandle(7100);
    let resolveLoad!: (h: ServerHandle) => void;
    const loadModel = vi.fn().mockImplementation(
      () =>
        new Promise<ServerHandle>((res) => {
          resolveLoad = res;
        }),
    );
    const pool = createLruPool({ loadModel }, 1);

    const acquireP = pool.acquire('X'); // inFlight['X'] reserved synchronously
    // Flush microtasks so the gated load reaches loadModel (resolveLoad assigned).
    await new Promise((r) => setTimeout(r, 0));
    const releaseP = pool.release('X'); // sees the in-flight load, waits for it
    resolveLoad(handle); // load now completes
    await Promise.all([acquireP, releaseP]);

    expect(handle.stop).toHaveBeenCalledOnce(); // released handle was stopped
    expect(pool.getStatus().loaded).toHaveLength(0); // entry did not leak back in
  });
});

describe('LruPool.setMaxConcurrent during a load', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  /** A pool whose loads wait until the test hands over their server. */
  function makeHeldPool(max: number) {
    const finish = new Map<string, (h: ServerHandle) => void>();
    const fail = new Map<string, (e: Error) => void>();
    const loadModel = vi.fn(
      (id: string) =>
        new Promise<ServerHandle>((resolve, reject) => {
          finish.set(id, resolve);
          fail.set(id, reject);
        }),
    );
    const pool = createLruPool({ loadModel }, max);
    const load = async (id: string, handle: ServerHandle) => {
      const acquired = pool.acquire(id);
      await flush();
      finish.get(id)?.(handle);
      await acquired;
    };
    return { pool, load, finish, fail };
  }

  it('makes room for the model that is loading', async () => {
    const { pool, load, finish } = makeHeldPool(2);
    const a = makeFakeHandle(7500);
    const b = makeFakeHandle(7501);
    await load('A', a);
    const loadingB = pool.acquire('B');
    await flush();

    await pool.setMaxConcurrent(1);
    // B already takes up memory while it loads, so A does not wait for it.
    expect(a.stop).toHaveBeenCalledOnce();
    finish.get('B')?.(b);
    await loadingB;

    expect(pool.getStatus().loaded.map((entry) => entry.modelId)).toEqual(['B']);
    expect(a.stop).toHaveBeenCalledOnce();
    expect(b.stop).not.toHaveBeenCalled();
  });

  it('gives the place of a load that failed back', async () => {
    const { pool, load, fail } = makeHeldPool(2);
    const loadingA = pool.acquire('A');
    const failed = expect(loadingA).rejects.toThrow('no memory');
    await flush();
    fail.get('A')?.(new Error('no memory'));
    await failed;

    const b = makeFakeHandle(7510);
    await load('B', b);
    await pool.setMaxConcurrent(1);
    expect(b.stop).not.toHaveBeenCalled();
  });

  it('stops each server once when the app closes during the change', async () => {
    const { pool, load, finish } = makeHeldPool(2);
    let stopped: () => void = () => undefined;
    const a = makeFakeHandle(7520);
    vi.mocked(a.stop).mockReturnValue(
      new Promise<void>((resolve) => {
        stopped = resolve;
      }),
    );
    const b = makeFakeHandle(7521);
    await load('A', a);
    const refused = expect(pool.acquire('B')).rejects.toThrow(/shut down/);
    await flush();

    const resized = pool.setMaxConcurrent(1);
    let isShutDown = false;
    const shutdown = pool.shutdownAll().then(() => {
      isShutDown = true;
    });
    finish.get('B')?.(b);
    await refused;
    await flush();
    // The server of A is still ending: closing the app now would leave it behind.
    expect(isShutDown).toBe(false);

    stopped();
    await Promise.all([resized, shutdown]);
    expect(a.stop).toHaveBeenCalledOnce();
    expect(b.stop).toHaveBeenCalledOnce();
    expect(pool.getStatus().loaded).toHaveLength(0);
  });

  it('is not shut down while a server it had to give up is still ending', async () => {
    const { pool, load } = makeHeldPool(2);
    let stopped: () => void = () => undefined;
    const a = makeFakeHandle(7525);
    vi.mocked(a.stop).mockReturnValue(
      new Promise<void>((resolve) => {
        stopped = resolve;
      }),
    );
    await load('A', a);
    await load('B', makeFakeHandle(7526));

    void pool.setMaxConcurrent(1);
    let isShutDown = false;
    const shutdown = pool.shutdownAll().then(() => {
      isShutDown = true;
    });
    await flush();
    expect(isShutDown).toBe(false);
    stopped();
    await shutdown;
    expect(a.stop).toHaveBeenCalledOnce();
  });

  it('stops a server once that is released and replaced at the same moment', async () => {
    const { pool, finish } = makeHeldPool(1);
    const a = makeFakeHandle(7530);
    vi.mocked(a.stop).mockImplementation(() => new Promise((r) => setTimeout(r, 5)));
    const loadingA = pool.acquire('A');
    const loadingB = pool.acquire('B');
    const released = pool.release('A');
    await flush();
    finish.get('A')?.(a);
    await loadingA;
    await released;
    await flush();
    finish.get('B')?.(makeFakeHandle(7531));
    await loadingB;

    expect(a.stop).toHaveBeenCalledOnce();
    expect(pool.getStatus().loaded.map((entry) => entry.modelId)).toEqual(['B']);
  });
});

describe('LruPool.acquire while a server is still ending', () => {
  async function releaseSlowly(max: number) {
    const loadModel = makeLoadModel(() => makeFakeHandle());
    const pool = createLruPool({ loadModel }, max);
    const leaving = await pool.acquire('leaving');
    let end: () => void = () => undefined;
    vi.mocked(leaving.stop).mockReturnValue(
      new Promise((resolve) => {
        end = resolve;
      }),
    );
    void pool.release('leaving');
    const next = pool.acquire('next');
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { loadModel, next, end: () => end() };
  }

  it('waits for its place', async () => {
    const { loadModel, next, end } = await releaseSlowly(1);
    expect(loadModel).toHaveBeenCalledTimes(1);
    end();
    await next;
    expect(loadModel).toHaveBeenCalledTimes(2);
  });

  it('does not wait when there is another place', async () => {
    const { next, end } = await releaseSlowly(2);
    await expect(next).resolves.toBeDefined();
    end();
  });
});

describe('LruPool with a server that cannot be stopped', () => {
  /** A server that is told to stop in vain, until the test lets it end. */
  function makeStuckHandle(port = 7700) {
    let end = (): void => undefined;
    const exited = new Promise<void>((resolve) => {
      end = resolve;
    });
    const handle: ServerHandle = { ...makeFakeHandle(port), exited };
    vi.mocked(handle.stop).mockRejectedValue(new ServerStillRunningError(handle));
    return { handle, end };
  }

  async function makePool(max: number) {
    const stuck = makeStuckHandle();
    const loadModel = makeLoadModel((id) => (id === 'stuck' ? stuck.handle : makeFakeHandle()));
    const pool = createLruPool({ loadModel }, max);
    await pool.acquire('stuck');
    return { stuck, loadModel, pool, names: () => loadModel.mock.calls.map(([id]) => id) };
  }

  it('does not load another model in its place, and says why', async () => {
    const { pool, names } = await makePool(1);
    await expect(pool.acquire('next')).rejects.toThrow(/process 77000\) could not be stopped/);
    await expect(pool.acquire('next')).rejects.toBeInstanceOf(ServerStillRunningError);
    expect(names()).toEqual(['stuck']);
  });

  it('gives its place back once it ends after all', async () => {
    const { pool, names, stuck } = await makePool(1);
    await expect(pool.acquire('next')).rejects.toBeInstanceOf(ServerStillRunningError);
    stuck.end();
    await stuck.handle.exited;
    await pool.acquire('next');
    expect(names()).toEqual(['stuck', 'next']);
  });

  it('is told once more by the load that needs its place', async () => {
    const { pool, names, stuck } = await makePool(1);
    vi.mocked(stuck.handle.stop)
      .mockRejectedValueOnce(new ServerStillRunningError(stuck.handle))
      .mockResolvedValueOnce(undefined);
    await pool.acquire('next');
    expect(names()).toEqual(['stuck', 'next']);
    expect(stuck.handle.stop).toHaveBeenCalledTimes(2);
  });

  it('is told again each time it is released, until it has ended', async () => {
    const { pool, stuck } = await makePool(1);
    await expect(pool.release('stuck')).rejects.toBeInstanceOf(ServerStillRunningError);
    await expect(pool.release('stuck')).rejects.toBeInstanceOf(ServerStillRunningError);
    expect(stuck.handle.stop).toHaveBeenCalledTimes(2);
    vi.mocked(stuck.handle.stop).mockResolvedValueOnce(undefined);
    await pool.release('stuck');
    await pool.release('stuck');
    expect(stuck.handle.stop).toHaveBeenCalledTimes(3);
  });

  it('is told again when its model is released after it had to make room', async () => {
    const { pool, stuck } = await makePool(1);
    await expect(pool.acquire('next')).rejects.toBeInstanceOf(ServerStillRunningError);
    await expect(pool.release('stuck')).rejects.toBeInstanceOf(ServerStillRunningError);
    expect(stuck.handle.stop).toHaveBeenCalledTimes(3);
    await pool.release('next');
  });

  it('leaves the other places to the other models', async () => {
    const { pool } = await makePool(2);
    await expect(pool.release('stuck')).rejects.toBeInstanceOf(ServerStillRunningError);
    await pool.acquire('a');
    await pool.acquire('b');
    expect(pool.getStatus().loaded.map(({ modelId }) => modelId)).toEqual(['b']);
  });

  describe('when the limit is lowered', () => {
    const loadedIn = (pool: { getStatus(): { loaded: Array<{ modelId: string }> } }) =>
      pool.getStatus().loaded.map(({ modelId }) => modelId);

    it('says that it still takes up a place, and leaves the last working model alone', async () => {
      const { pool } = await makePool(2);
      const other = await pool.acquire('other');
      await expect(pool.setMaxConcurrent(1)).rejects.toThrow(
        /process 77000\) could not be stopped/,
      );
      expect(loadedIn(pool)).toEqual(['other']);
      expect(other.stop).not.toHaveBeenCalled();
      // What the person asked for holds from now on, although one server is over it.
      expect(pool.getStatus().maxConcurrent).toBe(1);
    });

    it('stops another one instead while more than one works', async () => {
      const { pool } = await makePool(3);
      await pool.acquire('a');
      await pool.acquire('b');
      await pool.setMaxConcurrent(2);
      expect(loadedIn(pool)).toEqual(['b']);
    });

    it('tells it once more, and is done when that works', async () => {
      const { pool, stuck } = await makePool(2);
      await pool.acquire('other');
      vi.mocked(stuck.handle.stop)
        .mockRejectedValueOnce(new ServerStillRunningError(stuck.handle))
        .mockResolvedValueOnce(undefined);
      await pool.setMaxConcurrent(1);
      expect(stuck.handle.stop).toHaveBeenCalledTimes(2);
      expect(loadedIn(pool)).toEqual(['other']);
    });

    it('can be asked for again, and works once the server has ended', async () => {
      const { pool, stuck } = await makePool(2);
      await pool.acquire('other');
      await expect(pool.setMaxConcurrent(1)).rejects.toBeInstanceOf(ServerStillRunningError);
      await expect(pool.setMaxConcurrent(1)).rejects.toBeInstanceOf(ServerStillRunningError);
      stuck.end();
      await stuck.handle.exited;
      await pool.setMaxConcurrent(1);
      expect(loadedIn(pool)).toEqual(['other']);
    });

    it('waits for one that is still ending', async () => {
      const { pool, stuck } = await makePool(2);
      await pool.acquire('other');
      let end = (): void => undefined;
      vi.mocked(stuck.handle.stop).mockReturnValue(
        new Promise((resolve) => {
          end = resolve;
        }),
      );
      void pool.release('stuck');
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(loadedIn(pool)).toEqual(['other']);
      let isDone = false;
      const resized = pool.setMaxConcurrent(1).then(() => {
        isDone = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(isDone).toBe(false);
      end();
      await resized;
      expect(loadedIn(pool)).toEqual(['other']);
    });
  });

  it('counts one that did not even finish loading', async () => {
    const { handle } = makeStuckHandle();
    const loadModel = vi.fn().mockRejectedValueOnce(new ServerStillRunningError(handle));
    const pool = createLruPool({ loadModel }, 1);
    await expect(pool.acquire('stuck')).rejects.toBeInstanceOf(ServerStillRunningError);
    await expect(pool.acquire('next')).rejects.toBeInstanceOf(ServerStillRunningError);
    expect(loadModel).toHaveBeenCalledOnce();
  });

  it('is told once more when the app closes, which does not wait for ever', async () => {
    const { pool, stuck } = await makePool(1);
    await pool.release('stuck').catch(() => undefined);
    await pool.shutdownAll();
    expect(stuck.handle.stop).toHaveBeenCalledTimes(2);
  });
});

describe('LruPool crash handling', () => {
  function makeCrashableHandle(port: number) {
    let crash: () => void = () => undefined;
    const handle: ServerHandle = {
      ...makeFakeHandle(port),
      onCrash: (cb) => {
        crash = () => cb({ exitCode: 139, stderr: 'sigsegv' });
      },
    };
    return { handle, crash: () => crash() };
  }

  it('drops a crashed server, so the next acquire loads a new one', async () => {
    const first = makeCrashableHandle(7200);
    const second = makeCrashableHandle(7201);
    const loadModel = vi
      .fn()
      .mockResolvedValueOnce(first.handle)
      .mockResolvedValueOnce(second.handle);
    const pool = createLruPool({ loadModel }, 1);

    await pool.acquire('model-a');
    first.crash();

    expect(pool.getStatus().loaded).toHaveLength(0);
    expect(await pool.acquire('model-a')).toBe(second.handle);
  });

  it('ignores a late crash report from a server that was already replaced', async () => {
    const first = makeCrashableHandle(7300);
    const second = makeCrashableHandle(7301);
    const loadModel = vi
      .fn()
      .mockResolvedValueOnce(first.handle)
      .mockResolvedValueOnce(second.handle);
    const pool = createLruPool({ loadModel }, 1);

    await pool.acquire('model-a');
    await pool.release('model-a');
    await pool.acquire('model-a');
    first.crash();

    expect(pool.getStatus().loaded.map((e) => e.handle)).toEqual([second.handle]);
  });
});

describe('LruPool.shutdownAll during a load', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('stops a server that becomes ready after the shutdown began', async () => {
    const handle = makeFakeHandle(7400);
    let finishLoad: (h: ServerHandle) => void = () => undefined;
    const loadModel = vi.fn(
      () =>
        new Promise<ServerHandle>((resolve) => {
          finishLoad = resolve;
        }),
    );
    const pool = createLruPool({ loadModel }, 1);

    const acquired = pool.acquire('model-a');
    const refused = expect(acquired).rejects.toThrow(/shut down/);
    await flush();
    const shutdown = pool.shutdownAll();
    finishLoad(handle);
    await shutdown;
    await refused;

    expect(handle.stop).toHaveBeenCalledOnce();
    expect(pool.getStatus().loaded).toHaveLength(0);
  });

  it('aborts the running load, skips queued ones and refuses new ones', async () => {
    const loadModel = vi.fn(
      (_id: string, signal: AbortSignal) =>
        new Promise<ServerHandle>((_res, rej) =>
          signal.addEventListener('abort', () => rej(signal.reason)),
        ),
    );
    const pool = createLruPool({ loadModel }, 1);

    const running = expect(pool.acquire('model-a')).rejects.toThrow(/shut down/);
    const queued = expect(pool.acquire('model-b')).rejects.toThrow(/shut down/);
    await flush();
    await pool.shutdownAll();
    await Promise.all([running, queued]);

    await expect(pool.acquire('model-c')).rejects.toThrow(/shut down/);
    expect(loadModel).toHaveBeenCalledOnce();
  });
});
