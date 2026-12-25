/** Node fires a longer timer at once, so a larger limit is cut to this. */
const MAX_TIMER_MS = 2_147_483_647;

export interface RunClock {
  /** Time spent working: the wall clock without the waits. */
  workedMs(): number;
  /** Runs `wait` without counting its time. */
  whileStopped(wait: () => Promise<void>): Promise<void>;
  /** Releases the timer. */
  dispose(): void;
}

/** Counts a run's working time and calls `onExpired` once it passes `limitMs`. */
export function createRunClock(
  limitMs: number,
  now: () => number,
  onExpired: () => void,
): RunClock {
  const startedAt = now();
  let waitedMs = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const workedMs = () => now() - startedAt - waitedMs;
  const startTimer = () => {
    const remaining = Math.max(0, limitMs - workedMs());
    timer = setTimeout(onExpired, Math.min(remaining, MAX_TIMER_MS));
  };

  startTimer();
  return {
    workedMs,
    async whileStopped(wait) {
      clearTimeout(timer);
      const waitStartedAt = now();
      try {
        await wait();
      } finally {
        waitedMs += now() - waitStartedAt;
        startTimer();
      }
    },
    dispose: () => clearTimeout(timer),
  };
}
