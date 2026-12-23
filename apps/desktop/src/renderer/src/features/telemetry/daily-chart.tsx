import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { CHART_CURSOR, CHART_GRID, CHART_TICK } from './chart-theme.js';
import type { DailyUsagePoint } from './daily-usage.js';

import { Glass, SubviewState } from '@/components/console/index.js';
import { formatDate } from '@/lib/format.js';

/** `2026-12-23` names a calendar day, so read it in local time, not UTC. */
function formatDay(day: string): string {
  return formatDate(`${day}T00:00`);
}

interface DailyChartProps {
  points: DailyUsagePoint[];
  measure: 'tokens' | 'spend';
  /** What one column counts, for the tooltip: "Tokens". */
  unit: string;
  color: string;
  /** Short form for the axis. */
  formatTick: (value: number) => string;
  /** Exact form for the tooltip. */
  formatValue: (value: number) => string;
  /** Said instead of an empty grid when every day is zero. */
  emptyTitle: string;
}

/** One column per day, on glass. */
export function DailyChart({
  points,
  measure,
  unit,
  color,
  formatTick,
  formatValue,
  emptyTitle,
}: DailyChartProps) {
  if (points.every((point) => point[measure] === 0)) {
    return <SubviewState state="empty" title={emptyTitle} />;
  }

  return (
    <Glass className="px-3 pb-2 pt-4">
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={points} margin={{ top: 4, right: 24, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART_GRID} />
          <XAxis
            dataKey="day"
            tick={CHART_TICK}
            tickFormatter={formatDay}
            tickLine={false}
            axisLine={{ stroke: 'var(--hairline-strong)' }}
            tickMargin={8}
            minTickGap={32}
          />
          <YAxis
            width="auto"
            tick={CHART_TICK}
            tickFormatter={(value: number) => formatTick(value)}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
          />
          <Tooltip
            cursor={CHART_CURSOR}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as DailyUsagePoint | undefined;
              return active && point ? (
                <ChartTooltip
                  value={formatValue(point[measure])}
                  label={`${unit}, ${formatDay(point.day)}`}
                />
              ) : null;
            }}
          />
          <Bar
            dataKey={measure}
            fill={color}
            maxBarSize={16}
            radius={[2, 2, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </Glass>
  );
}

function ChartTooltip({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-inset border border-hairline-strong bg-black px-3 py-2">
      <p className="text-body-strong tabular-nums">{value}</p>
      <p className="text-caption text-muted-foreground">{label}</p>
    </div>
  );
}
