import type { LocalGgufError } from '@team-x/shared-types';
// packages/local-gguf-runtime/src/pool/lru-pool.ts
import type { ServerHandle } from '../runtime/server-lifecycle';

export class LruPoolError extends Error {
  constructor(public readonly error: LocalGgufError) {
    super(`LruPoolError: ${JSON.stringify(error)}`);
    this.name = 'LruPoolError';
  }
}

export interface LruPoolDeps {
  /** `signal` aborts when the pool shuts down; pass it to `spawnServer` so quitting never waits for a load. */
  loadModel: (modelId: string, signal: AbortSignal) => Promise<ServerHandle>;
}

export interface LoadedEntry {
  modelId: string;
  handle: ServerHandle;
  loadedAt: number;
  lastAccessedAt: number;
}

export interface LruPool {
  acquire(modelId: string): Promise<ServerHandle>;
  release(modelId: string): Promise<void>;
  setMaxConcurrent(n: number): Promise<void>;
  getStatus(): { loaded: LoadedEntry[]; maxConcurrent: number };
  /** Stops every server, including one that is still loading. The pool takes no loads afterwards. */
  shutdownAll(): Promise<void>;
}

export function createLruPool(deps: LruPoolDeps, initialMax: number): LruPool {
  if (initialMax < 1) throw new Error('maxConcurrent must be at least 1');
  let maxConcurrent = initialMax;
  const entries = new Map<string, LoadedEntry>();
  const inFlight = new Map<string, Promise<ServerHandle>>();
  // Serializes the capacity-check + load + commit critical section. Without it,
  // two concurrent acquires for different models both observe spare capacity
  // and both load, exceeding maxConcurrent (with the default max=1, that means
  // two llama-server processes — an OOM risk). The gate never rejects (the load
  // body swallows errors into the per-load promise), so the chain stays alive.
  let loadGate: Promise<void> = Promise.resolve();
  /** The gate lets one load through at a time. It takes up a place from its start. */
  let isLoading = false;
  /** Servers on their way out. They are in no other list, and a shutdown waits for them. */
  const stopping = new Set<Promise<void>>();
  const shutdown = new AbortController();

  function stopQuietly(handle: ServerHandle): Promise<void> {
    const stopped = handle
      .stop()
      .catch(() => undefined) // Best effort: the process may already be gone.
      .finally(() => stopping.delete(stopped));
    stopping.add(stopped);
    return stopped;
  }

  async function evictOldest() {
    let oldest: LoadedEntry | null = null;
    for (const e of entries.values()) {
      if (!oldest || e.lastAccessedAt < oldest.lastAccessedAt) oldest = e;
    }
    if (oldest) {
      entries.delete(oldest.modelId);
      await stopQuietly(oldest.handle);
    }
  }

  /** The limit can change while a server stops, so it is read again after each one. */
  async function makeRoom() {
    while (entries.size > 0 && entries.size + (isLoading ? 1 : 0) > maxConcurrent) {
      await evictOldest();
    }
  }

  /** A server holds its memory until it has ended, also when its place was given back. */
  async function waitForPlace() {
    while (stopping.size > 0 && entries.size + stopping.size + 1 > maxConcurrent) {
      await Promise.race(stopping);
    }
  }

  function commit(modelId: string, handle: ServerHandle) {
    const now = Date.now();
    const entry: LoadedEntry = { modelId, handle, loadedAt: now, lastAccessedAt: now };
    entries.set(modelId, entry);
    handle.onCrash(() => {
      if (entries.get(modelId) === entry) entries.delete(modelId);
    });
  }

  async function loadAndCommit(modelId: string): Promise<ServerHandle> {
    shutdown.signal.throwIfAborted();
    isLoading = true;
    try {
      await makeRoom();
      await waitForPlace();
      const handle = await deps.loadModel(modelId, shutdown.signal);
      if (shutdown.signal.aborted) {
        await stopQuietly(handle);
        throw shutdown.signal.reason;
      }
      commit(modelId, handle);
      return handle;
    } finally {
      isLoading = false;
    }
  }

  return {
    async acquire(modelId) {
      shutdown.signal.throwIfAborted();
      const existing = entries.get(modelId);
      if (existing) {
        existing.lastAccessedAt = Date.now();
        return existing.handle;
      }
      const pending = inFlight.get(modelId);
      if (pending) return pending;

      // Reserve the in-flight slot SYNCHRONOUSLY (before any await) via a
      // deferred promise, so a concurrent acquire for this same id dedups, and
      // the serialized gate below enforces capacity against committed entries.
      let resolveLoad!: (h: ServerHandle) => void;
      let rejectLoad!: (e: unknown) => void;
      const loadPromise = new Promise<ServerHandle>((res, rej) => {
        resolveLoad = res;
        rejectLoad = rej;
      });
      inFlight.set(modelId, loadPromise);

      loadGate = loadGate.then(async () => {
        try {
          const handle = await loadAndCommit(modelId);
          inFlight.delete(modelId);
          resolveLoad(handle);
        } catch (e) {
          inFlight.delete(modelId);
          rejectLoad(e);
        }
      });

      return loadPromise;
    },
    async release(modelId) {
      // If a load is still in flight, wait for it before stopping so the
      // release isn't silently dropped (which would leak the entry into the
      // pool once the load commits). A load that fails leaves nothing to stop.
      await inFlight.get(modelId)?.catch(() => undefined);
      const entry = entries.get(modelId);
      if (!entry) return;
      entries.delete(modelId);
      await stopQuietly(entry.handle);
    },
    async setMaxConcurrent(n) {
      if (n < 1) throw new LruPoolError({ kind: 'pool-full', current: entries.size, max: n });
      maxConcurrent = Math.floor(n);
      await makeRoom();
    },
    getStatus() {
      return {
        loaded: Array.from(entries.values()).map((e) => ({ ...e })),
        maxConcurrent,
      };
    },
    async shutdownAll() {
      shutdown.abort(new Error('The local model pool has shut down.'));
      const all = Array.from(entries.values());
      entries.clear();
      for (const { handle } of all) void stopQuietly(handle);
      await loadGate;
      await Promise.all(stopping);
    },
  };
}
