/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useUsageToday } from './use-usage-today.js';

import { installBridge, renderQueryHook } from '@/test/harness';

beforeEach(() => {
  vi.stubEnv('TZ', 'America/New_York');
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('useUsageToday', () => {
  it.each([
    ['forward', 2, 8],
    ['back', 10, 1],
  ])('asks for one whole local day when clocks go %s', (_way, month, date) => {
    vi.setSystemTime(new Date(2026, month, date, 12));
    const costBreakdown = vi.fn(async () => []);
    installBridge({ telemetry: { costBreakdown } });
    renderQueryHook(() => useUsageToday('co-1'));
    expect(costBreakdown).toHaveBeenCalledWith(
      expect.objectContaining({
        fromMs: new Date(2026, month, date).getTime(),
        toMs: new Date(2026, month, date + 1).getTime() - 1,
      }),
    );
  });

  it('counts the runs whose cost it cannot know', async () => {
    installBridge({
      telemetry: {
        costBreakdown: async () => [
          { totalTokens: 100, costUsd: '1.20', unpricedRuns: 0 },
          { totalTokens: 50, costUsd: '0', unpricedRuns: 2 },
        ],
      },
    });
    const { result } = renderQueryHook(() => useUsageToday('co-1'));
    await waitFor(() =>
      expect(result.current.data).toEqual({ tokens: 150, costUsd: 1.2, unpricedRuns: 2 }),
    );
  });
});
