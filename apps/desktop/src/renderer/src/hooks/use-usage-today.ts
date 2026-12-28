import { useCostBreakdown } from './use-telemetry.js';

import { endOfDay, startOfDay } from '@/lib/local-day.js';

export interface UsageToday {
  tokens: number;
  costUsd: number;
  /** Runs that `costUsd` leaves out, because their model has no known price. */
  unpricedRuns: number;
}

/** Midnight to midnight, local time. The bounds change once a day, so the query key is stable. */
function todayRange(): { fromMs: number; toMs: number } {
  const now = Date.now();
  return { fromMs: startOfDay(now), toMs: endOfDay(now) };
}

export function useUsageToday(companyId: string | null) {
  const query = useCostBreakdown(companyId ? { companyId, ...todayRange() } : null);
  const usage: UsageToday | undefined = query.data?.reduce<UsageToday>(
    (sum, row) => ({
      tokens: sum.tokens + row.totalTokens,
      costUsd: sum.costUsd + Number.parseFloat(row.costUsd),
      unpricedRuns: sum.unpricedRuns + row.unpricedRuns,
    }),
    { tokens: 0, costUsd: 0, unpricedRuns: 0 },
  );
  return { ...query, data: usage };
}
