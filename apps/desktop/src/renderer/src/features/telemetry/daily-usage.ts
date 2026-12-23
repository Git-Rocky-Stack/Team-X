import { toDateInput } from '@/lib/date-input.js';
import { addDays, endOfDay, startOfDay } from '@/lib/local-day.js';

export interface DailyUsagePoint {
  /** Local calendar day, `YYYY-MM-DD`, as the run history groups it. */
  day: string;
  tokens: number;
  spend: number;
  /** Runs whose price is unknown, so `spend` leaves them out. */
  unpricedRuns: number;
}

interface DailyUsageRow {
  day: string;
  totalTokens: number;
  costUsd: string;
  unpricedRuns: number;
}

export interface UsageWindow {
  fromMs: number;
  toMs: number;
}

/**
 * The last `days` local calendar days, today included. It ends tonight rather
 * than now, so runs that finish while the view is open still count.
 */
export function usageWindow(nowMs: number, days: number): UsageWindow {
  return { fromMs: addDays(startOfDay(nowMs), 1 - days), toMs: endOfDay(nowMs) };
}

/**
 * One point per calendar day of the window. The query only returns days that
 * had runs; without the quiet days in between, a chart would draw two runs a
 * month apart side by side.
 */
export function dailyUsagePoints(
  rows: readonly DailyUsageRow[],
  { fromMs, toMs }: UsageWindow,
): DailyUsagePoint[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const points: DailyUsagePoint[] = [];
  for (let ms = fromMs; ms <= toMs; ms = addDays(ms, 1)) {
    const day = toDateInput(ms);
    const row = byDay.get(day);
    points.push({
      day,
      tokens: row?.totalTokens ?? 0,
      spend: row ? Number.parseFloat(row.costUsd) : 0,
      unpricedRuns: row?.unpricedRuns ?? 0,
    });
  }
  return points;
}
