const DAY_MS = 86_400_000;

export interface DailyUsagePoint {
  /** UTC calendar day, `YYYY-MM-DD`, as the run history groups it. */
  day: string;
  tokens: number;
  spend: number;
}

interface DailyUsageRow {
  day: string;
  totalTokens: number;
  costUsd: string;
}

/** Midnight UTC of the first of `days` calendar days ending today. */
export function windowStartMs(nowMs: number, days: number): number {
  return (Math.floor(nowMs / DAY_MS) - (days - 1)) * DAY_MS;
}

/**
 * One point per calendar day from `fromMs` to `toMs`. The query only returns
 * days that had runs; without the quiet days in between, a chart would draw
 * two runs a month apart side by side.
 */
export function dailyUsagePoints(
  rows: readonly DailyUsageRow[],
  fromMs: number,
  toMs: number,
): DailyUsagePoint[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const points: DailyUsagePoint[] = [];
  for (let ms = fromMs; ms <= toMs; ms += DAY_MS) {
    const day = new Date(ms).toISOString().slice(0, 10);
    const row = byDay.get(day);
    points.push({
      day,
      tokens: row?.totalTokens ?? 0,
      spend: row ? Number.parseFloat(row.costUsd) : 0,
    });
  }
  return points;
}
