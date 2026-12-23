import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useDailyUsage } from './use-telemetry.js';

import { ipc } from '@/lib/ipc.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Events after which a run's tokens and cost are on record. */
const USAGE_EVENTS = new Set([
  'command.executed',
  'agentic.completed',
  'agentic.failed',
  'work.completed',
  'work.failed',
]);

export interface UsageToday {
  tokens: number;
  costUsd: number;
}

/** Midnight to midnight, local time. The bounds change once a day, so the query key is stable. */
function todayRange(): { fromMs: number; toMs: number } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return { fromMs: start.getTime(), toMs: start.getTime() + DAY_MS - 1 };
}

export function useUsageToday(companyId: string | null) {
  const query = useDailyUsage(companyId ? { companyId, ...todayRange() } : null);
  const usage: UsageToday | undefined = query.data?.reduce<UsageToday>(
    (sum, row) => ({
      tokens: sum.tokens + row.totalTokens,
      costUsd: sum.costUsd + Number.parseFloat(row.costUsd),
    }),
    { tokens: 0, costUsd: 0 },
  );
  return { ...query, data: usage };
}

/**
 * Refresh every telemetry query when a run finishes, wherever it was started.
 * Mounted once by the shell so readouts stay live on every view.
 */
export function useUsageEventSync(companyId: string | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!companyId) return;
    return ipc.events.onDashboard((event) => {
      if (event.companyId !== companyId || !USAGE_EVENTS.has(event.type)) return;
      void queryClient.invalidateQueries({ queryKey: ['telemetry'] });
    });
  }, [companyId, queryClient]);
}
