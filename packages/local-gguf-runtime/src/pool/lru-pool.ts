import type { LocalGgufError } from '@team-x/shared-types';
// packages/local-gguf-runtime/src/pool/lru-pool.ts
import {
  type ServerHandle,
  type ServerProcess,
  ServerStillRunningError,
} from '../runtime/server-lifecycle';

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
  /** Rejects with `ServerStillRunningError` when a server that cannot be stopped holds the last place. */
  acquire(modelId: string): Promise<ServerHandle>;
  /** Rejects with `ServerStillRunningError` when the server cannot be stopped. It keeps its place. */
  release(modelId: string): Promise<void>;
  /**
   * The limit holds at once. Resolves when no more servers than that are left, and
   * rejects with `ServerStillRunningError` when one over it cannot be stopped. Call
   * it again to try again.
   */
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
  /**
   * Servers on their way out, each with the attempt to stop it, or null once
   * that has failed. They hold their memory until they have ended, so they count
   * against the limit until then. They are in no other list.
   */
  const leaving = new Map<ServerProcess, Promise<void> | null>();
  /** Tells which of those on their way out ran a model, for whoever releases it. */
  const modelOf = new WeakMap<ServerProcess, string>();
  const shutdown = new AbortController();

  function keepPlaceOf(server: ServerProcess, attempt: Promise<void> | null) {
    if (!leaving.has(server)) void server.exited.then(() => leaving.delete(server));
    leaving.set(server, attempt);
  }

  /** Never rejects. A server that would not stop is still in `leaving` afterwards. */
  function stop(server: ServerProcess): Promise<void> {
    const attempt = server.stop().then(
      () => {
        leaving.delete(server);
      },
      () => {
        if (leaving.has(server)) leaving.set(server, null);
      },
    );
    keepPlaceOf(server, attempt);
    return attempt;
  }

  const attempts = () => [...leaving.values()].filter((attempt) => attempt !== null);

  /** An attempt to stop a server may fail and the next one work. */
  function retryStops() {
    for (const [server, attempt] of leaving) if (attempt === null) void stop(server);
  }

  async function evictOldest() {
    let oldest: LoadedEntry | null = null;
    for (const e of entries.values()) {
      if (!oldest || e.lastAccessedAt < oldest.lastAccessedAt) oldest = e;
    }
    if (oldest) {
      entries.delete(oldest.modelId);
      await stop(oldest.handle);
    }
  }

  const wanted = () => entries.size + (isLoading ? 1 : 0);

  /**
   * Stops models until no more servers are left than the limit allows, those on
   * their way out included. One that will not end is told once more, then takes the
   * place of the oldest model. Rejects when that would leave fewer than `toKeep`.
   * The limit can change while a server stops, so it is read again after each one.
   */
  async function fitLimit(toKeep: 0 | 1) {
    while (entries.size > 0 && wanted() > maxConcurrent) await evictOldest();

    let mayRetry = true;
    while (leaving.size > 0 && wanted() + leaving.size > maxConcurrent) {
      const running = attempts();
      if (running.length > 0) {
        await Promise.race(running);
      } else if (mayRetry) {
        mayRetry = false;
        retryStops();
      } else if (entries.size > toKeep) {
        await evictOldest();
      } else {
        const [server] = leaving.keys();
        if (server) throw new ServerStillRunningError(server);
      }
    }
  }

  function commit(modelId: string, handle: ServerHandle) {
    const now = Date.now();
    const entry: LoadedEntry = { modelId, handle, loadedAt: now, lastAccessedAt: now };
    entries.set(modelId, entry);
    modelOf.set(handle, modelId);
    handle.onCrash(() => {
      if (entries.get(modelId) === entry) entries.delete(modelId);
    });
  }

  async function loadAndCommit(modelId: string): Promise<ServerHandle> {
    shutdown.signal.throwIfAborted();
    isLoading = true;
    try {
      await fitLimit(0);
      const handle = await deps.loadModel(modelId, shutdown.signal);
      if (shutdown.signal.aborted) {
        await stop(handle);
        throw shutdown.signal.reason;
      }
      commit(modelId, handle);
      return handle;
    } catch (error) {
      // It did not load, and could not be ended either.
      if (error instanceof ServerStillRunningError && !leaving.has(error.server)) {
        keepPlaceOf(error.server, null);
        modelOf.set(error.server, modelId);
      }
      throw error;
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
      const servers = [...leaving.keys()].filter((server) => modelOf.get(server) === modelId);
      const entry = entries.get(modelId);
      if (entry) servers.push(entry.handle);
      entries.delete(modelId);
      await Promise.all(servers.map((server) => leaving.get(server) ?? stop(server)));
      const stuck = servers.find((server) => leaving.has(server));
      if (stuck) throw new ServerStillRunningError(stuck);
    },
    async setMaxConcurrent(n) {
      if (n < 1) throw new LruPoolError({ kind: 'pool-full', current: entries.size, max: n });
      maxConcurrent = Math.floor(n);
      // Only the person who asked can end the server that is left, so they keep a model that works.
      await fitLimit(1);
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
      retryStops();
      for (const { handle } of all) void stop(handle);
      await loadGate;
      await Promise.all(attempts());
    },
  };
}
