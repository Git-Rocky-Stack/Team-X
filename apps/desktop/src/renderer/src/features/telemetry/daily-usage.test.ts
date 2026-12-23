import { describe, expect, it } from 'vitest';

import { dailyUsagePoints, windowStartMs } from './daily-usage.js';

const NOW = Date.UTC(2026, 2, 3, 15, 30);

describe('windowStartMs', () => {
  it('starts at midnight UTC and counts today as one of the days', () => {
    expect(new Date(windowStartMs(NOW, 1)).toISOString()).toBe('2026-03-03T00:00:00.000Z');
    expect(new Date(windowStartMs(NOW, 30)).toISOString()).toBe('2026-02-02T00:00:00.000Z');
  });
});

describe('dailyUsagePoints', () => {
  const rows = [
    { day: '2026-02-28', totalTokens: 1_200, costUsd: '0.034000' },
    { day: '2026-03-03', totalTokens: 90, costUsd: '0' },
  ];

  it('gives every calendar day a point, quiet days included', () => {
    const points = dailyUsagePoints(rows, windowStartMs(NOW, 5), NOW);
    expect(points).toEqual([
      { day: '2026-02-27', tokens: 0, spend: 0 },
      { day: '2026-02-28', tokens: 1_200, spend: 0.034 },
      { day: '2026-03-01', tokens: 0, spend: 0 },
      { day: '2026-03-02', tokens: 0, spend: 0 },
      { day: '2026-03-03', tokens: 90, spend: 0 },
    ]);
  });

  it('always covers the whole window', () => {
    expect(dailyUsagePoints([], windowStartMs(NOW, 30), NOW)).toHaveLength(30);
  });
});
