import { CHART_SERIES } from './chart-theme.js';

import { Glass } from '@/components/console/index.js';
import { formatUsd } from '@/lib/format.js';

export interface SpendBar {
  key: string;
  name: string;
  /** Quiet line under the name. */
  detail?: string;
  spend: number;
}

/**
 * Spend as one bar per row. Every row carries its name and its amount, so the
 * bar only has to show proportion.
 */
export function SpendBars({ bars }: { bars: readonly SpendBar[] }) {
  const most = Math.max(...bars.map((bar) => bar.spend));
  return (
    <Glass className="divide-y divide-hairline">
      {bars.map((bar) => (
        <div key={bar.key} className="space-y-1 px-4 py-2">
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 truncate text-body-sm">
              {bar.name}
              {bar.detail ? (
                <span className="ml-2 text-caption text-muted-foreground">{bar.detail}</span>
              ) : null}
            </span>
            <span className="shrink-0 text-body-sm tabular-nums">{formatUsd(bar.spend)}</span>
          </div>
          <div aria-hidden="true" className="h-2 bg-foreground/10">
            <div
              className="h-full rounded-r-inset"
              style={{
                width: `${most > 0 ? (bar.spend / most) * 100 : 0}%`,
                backgroundColor: CHART_SERIES.spend,
              }}
            />
          </div>
        </div>
      ))}
    </Glass>
  );
}
