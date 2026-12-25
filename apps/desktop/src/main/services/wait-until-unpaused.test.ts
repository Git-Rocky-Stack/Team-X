import { describe, expect, it, vi } from 'vitest';

import { waitUntilUnpaused } from './wait-until-unpaused.js';

describe('waitUntilUnpaused', () => {
  it('returns at once when nothing is paused', async () => {
    const isPaused = vi.fn(() => false);
    await waitUntilUnpaused(isPaused, new AbortController().signal);
    expect(isPaused).toHaveBeenCalledTimes(1);
  });

  it('waits until the pause ends', async () => {
    let left = 3;
    await waitUntilUnpaused(() => left-- > 0, new AbortController().signal, 1);
    expect(left).toBe(-1);
  });

  it('stops waiting when the run is stopped, before or during the wait', async () => {
    await expect(waitUntilUnpaused(() => true, AbortSignal.abort(), 1)).rejects.toMatchObject({
      name: 'AbortError',
    });
    const controller = new AbortController();
    const waiting = waitUntilUnpaused(() => true, controller.signal, 10_000);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  });
});
