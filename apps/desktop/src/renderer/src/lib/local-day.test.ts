import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, endOfDay, startOfDay } from './local-day.js';

const HOUR = 3_600_000;

// Clocks go forward on 8 March 2026 and back on 1 November 2026.
beforeEach(() => vi.stubEnv('TZ', 'America/New_York'));
afterEach(() => vi.unstubAllEnvs());

describe('local days', () => {
  it.each([
    ['an ordinary day', 6, 14, 24],
    ['the day clocks go forward', 2, 8, 23],
    ['the day clocks go back', 10, 1, 25],
  ])('run from midnight to midnight on %s', (_name, month, date, hours) => {
    const afternoon = new Date(2026, month, date, 15, 30).getTime();
    const start = startOfDay(afternoon);
    const end = endOfDay(afternoon);
    expect(new Date(start).getHours()).toBe(0);
    expect(end + 1 - start).toBe(hours * HOUR);
    expect(new Date(end).getDate()).toBe(date);
  });

  it('steps over a change of clocks without leaving midnight', () => {
    const start = startOfDay(new Date(2026, 2, 6).getTime());
    for (let days = -300; days <= 300; days += 1) {
      const day = addDays(start, days);
      expect(startOfDay(day)).toBe(day);
    }
  });
});
