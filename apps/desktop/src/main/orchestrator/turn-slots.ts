/** How many turns run at once: in the app, with each provider, and one in a conversation. */

import type { UpdateConcurrencyArgs } from './contracts.js';

function normalizePositiveInt(value: number, fallback = 1): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.round(value));
}

function normalizeCaps(caps: Record<string, number> = {}): Record<string, number> {
  return Object.fromEntries(
    Object.entries(caps).map(([kind, cap]) => [kind, normalizePositiveInt(cap)]),
  );
}

export interface TurnSlots {
  readonly taken: number;
  /** Whether the app may run one more turn. */
  hasRoom(): boolean;
  /** Whether this provider may. */
  hasRoomFor(providerKind: string | undefined): boolean;
  /** Ends the turn of a conversation. Undefined when none runs there. */
  controllerOf(threadId: string): AbortController | undefined;
  controllers(): AbortController[];
  /** Takes a slot. Call what it returns once, to free the slot. */
  take(threadId: string, providerKind: string | undefined, controller: AbortController): () => void;
  /** Resolves when no slot is taken. */
  idle(): Promise<void>;
  resize(limits: UpdateConcurrencyArgs): void;
}

export function createTurnSlots(limits: UpdateConcurrencyArgs): TurnSlots {
  let size = normalizePositiveInt(limits.slots ?? 1);
  let caps = normalizeCaps(limits.providerCaps);
  let taken = 0;
  const takenByProvider = new Map<string, number>();
  const controllers = new Map<string, AbortController>();
  let idleWaiters: Array<() => void> = [];

  function count(providerKind: string | undefined, change: 1 | -1): void {
    taken += change;
    if (!providerKind) return;
    takenByProvider.set(providerKind, (takenByProvider.get(providerKind) ?? 0) + change);
  }

  return {
    get taken() {
      return taken;
    },
    hasRoom: () => taken < size,
    hasRoomFor: (providerKind) =>
      !providerKind ||
      (takenByProvider.get(providerKind) ?? 0) < (caps[providerKind] ?? Number.POSITIVE_INFINITY),
    controllerOf: (threadId) => controllers.get(threadId),
    controllers: () => [...controllers.values()],

    take(threadId, providerKind, controller) {
      count(providerKind, 1);
      controllers.set(threadId, controller);
      return () => {
        count(providerKind, -1);
        controllers.delete(threadId);
        if (taken > 0) return;
        for (const resolve of idleWaiters) resolve();
        idleWaiters = [];
      };
    },

    idle() {
      if (taken === 0) return Promise.resolve();
      return new Promise((resolve) => {
        idleWaiters.push(resolve);
      });
    },

    resize({ slots, providerCaps }) {
      if (slots !== undefined) size = normalizePositiveInt(slots, size);
      caps = { ...caps, ...normalizeCaps(providerCaps) };
    },
  };
}
