import type { TelemetryKindFilter } from '@team-x/shared-types';
import { useMemo } from 'react';

import { CHART_SERIES } from './chart-theme.js';
import { DailyChart } from './daily-chart.js';
import { dailyUsagePoints, usageWindow } from './daily-usage.js';

import { Plate, Readout, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { telemetryRequestKind, useCompanyStats, useDailyUsage } from '@/hooks/use-telemetry.js';
import { formatSpend, unpricedNote } from '@/lib/cost.js';
import { formatCompact, formatDuration, formatUsd } from '@/lib/format.js';

/** Axis ticks are round numbers, so `600K` and never `600.0K`. */
const tokenTick = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

const WINDOW_DAYS = 30;
const WINDOW_LABEL = `Last ${WINDOW_DAYS} days`;

interface CompanyTelemetryProps {
  companyId: string;
  kindFilter: TelemetryKindFilter;
}

export function CompanyTelemetry({ companyId, kindFilter }: CompanyTelemetryProps) {
  const period = useMemo(() => usageWindow(Date.now(), WINDOW_DAYS), []);
  const kind = telemetryRequestKind(kindFilter);

  const statsQuery = useCompanyStats({ companyId, kind });
  const dailyQuery = useDailyUsage({ companyId, ...period, kind });

  if (statsQuery.isLoading || dailyQuery.isLoading) {
    return (
      <div className="rack" data-telemetry-company-state="loading">
        <ViewState state="loading" title="Loading company telemetry" />
      </div>
    );
  }

  if (!statsQuery.data || !dailyQuery.data) {
    return (
      <div className="rack" data-telemetry-company-state="error">
        <ViewState
          state="error"
          title="Company telemetry could not load"
          description="The run history could not be read. Your data is not affected."
          action={
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                void statsQuery.refetch();
                void dailyQuery.refetch();
              }}
            >
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  const stats = statsQuery.data;
  const points = dailyUsagePoints(dailyQuery.data, period);
  const missing = unpricedNote(stats.unpricedRuns);
  const missingInWindow = unpricedNote(points.reduce((sum, point) => sum + point.unpricedRuns, 0));

  return (
    <div className="rack">
      <Plate title="All time">
        <div className="grid grid-cols-3 gap-6 xl:grid-cols-5">
          <Readout
            label="Runs"
            value={stats.totalRuns.toLocaleString()}
            data-telemetry-stat="total-runs"
          />
          <Readout label="Tokens" value={formatCompact(stats.totalTokens)} />
          <Readout
            label="Spend"
            value={formatSpend(Number.parseFloat(stats.totalCostUsd), stats.unpricedRuns)}
          />
          <Readout label="Average latency" value={formatDuration(stats.avgLatencyMs)} />
          <Readout label="Tool calls" value={stats.totalToolCalls.toLocaleString()} />
        </div>
        {missing ? <p className="mt-4 text-body-sm text-hold">{missing}</p> : null}
      </Plate>

      {stats.totalRuns === 0 ? (
        <div className="rack" data-telemetry-company-state="empty">
          <ViewState
            state="empty"
            title="No runs yet"
            description="Message an employee or start a ticket, and its runs appear here."
          />
        </div>
      ) : (
        <div className="rack-row xl:grid-cols-2">
          <Plate title="Tokens per day" note={WINDOW_LABEL}>
            <DailyChart
              points={points}
              measure="tokens"
              unit="Tokens"
              color={CHART_SERIES.tokens}
              formatTick={tokenTick.format}
              formatValue={(value) => value.toLocaleString()}
              emptyTitle={`No tokens used in the last ${WINDOW_DAYS} days`}
            />
          </Plate>
          <Plate title="Spend per day" note={WINDOW_LABEL}>
            <DailyChart
              points={points}
              measure="spend"
              unit="Spend"
              color={CHART_SERIES.spend}
              formatTick={formatUsd}
              formatValue={formatUsd}
              emptyTitle={
                missingInWindow
                  ? `No run in the last ${WINDOW_DAYS} days has a price`
                  : `Nothing spent in the last ${WINDOW_DAYS} days`
              }
            />
            {missingInWindow ? (
              <p className="mt-4 text-body-sm text-hold">{missingInWindow}</p>
            ) : null}
          </Plate>
        </div>
      )}
    </div>
  );
}
