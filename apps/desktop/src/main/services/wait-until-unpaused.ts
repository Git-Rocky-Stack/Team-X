import { setTimeout as sleep } from 'node:timers/promises';

const DEFAULT_POLL_MS = 250;

/** Resolves once the workspace is not paused. Rejects with an `AbortError` when `signal` aborts. */
export async function waitUntilUnpaused(
  isPaused: () => boolean,
  signal: AbortSignal,
  pollMs: number = DEFAULT_POLL_MS,
): Promise<void> {
  while (isPaused()) await sleep(pollMs, undefined, { signal });
}
