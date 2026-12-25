import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dailyUsagePoints, usageWindow } from './daily-usage.js';

// Clocks go forward on 8 March 2026 and back on 1 November 2026.
beforeEach(() => vi.stubEnv('TZ', 'America/New_York'));
afterEach(() => vi.unstubAllEnvs());

/** Late in the evening, when it is already the next day in UTC. */
const evening = () => new Date(2026, 2, 9, 21, 30).getTime();

describe('usageWindow', () => {
  it('runs from local midnight to the end of today, and counts today as one of the days', () => {
    expect(usageWindow(evening(), 1)).toEqual({
      fromMs: new Date(2026, 2, 9).getTime(),
      toMs: new Date(2026, 2, 10).getTime() - 1,
    });
    expect(usageWindow(evening(), 30).fromMs).toBe(new Date(2026, 1, 8).getTime());
  });
});

describe('dailyUsagePoints', () => {
  it('gives every local calendar day a point, quiet days included', () => {
    const rows = [
      { day: '2026-03-07', totalTokens: 1_200, costUsd: '0.034000', unpricedRuns: 0 },
      { day: '2026-03-09', totalTokens: 90, costUsd: '0', unpricedRuns: 2 },
    ];
    expect(dailyUsagePoints(rows, usageWindow(evening(), 4))).toEqual([
      { day: '2026-03-06', tokens: 0, spend: 0, unpricedRuns: 0 },
      { day: '2026-03-07', tokens: 1_200, spend: 0.034, unpricedRuns: 0 },
      { day: '2026-03-08', tokens: 0, spend: 0, unpricedRuns: 0 },
      { day: '2026-03-09', tokens: 90, spend: 0, unpricedRuns: 2 },
    ]);
  });

  it.each([
    ['forward', 2, 20],
    ['back', 10, 12],
  ])('has one point for each of thirty days when clocks go %s', (_way, month, date) => {
    const now = new Date(2026, month, date, 9).getTime();
    const days = dailyUsagePoints([], usageWindow(now, 30)).map((point) => point.day);
    expect(new Set(days).size).toBe(30);
    expect(days).toHaveLength(30);
  });
});
