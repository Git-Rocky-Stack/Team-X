import type { TelemetryCostBreakdownRow, TelemetryKindFilter } from '@team-x/shared-types';
import { type ReactNode, useMemo, useState } from 'react';

import { usageWindow } from './daily-usage.js';
import { SpendBars } from './spend-bars.js';

import {
  Glass,
  Plate,
  Readout,
  Segmented,
  type SegmentedOption,
  ViewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { telemetryRequestKind, useCostBreakdown } from '@/hooks/use-telemetry.js';
import { formatCost, unpricedNote } from '@/lib/cost.js';
import { formatCompact, formatUsd } from '@/lib/format.js';

type DateRange = '7d' | '30d' | '90d' | 'all';

const RANGE_DAYS: Record<Exclude<DateRange, 'all'>, number> = { '7d': 7, '30d': 30, '90d': 90 };

const RANGE_OPTIONS: readonly SegmentedOption<DateRange>[] = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: 'all', label: 'All time' },
];

/** A model's spend, with the runs it leaves out. */
function rowSpend({ costUsd, totalRuns, unpricedRuns }: TelemetryCostBreakdownRow): string {
  if (unpricedRuns === 0) return formatUsd(costUsd);
  if (unpricedRuns >= totalRuns) return formatCost(costUsd, 'unknown');
  return `${formatUsd(costUsd)}, ${unpricedRuns.toLocaleString()} without a price`;
}

interface CostBreakdownProps {
  companyId: string;
  kindFilter: TelemetryKindFilter;
}

export function CostBreakdown({ companyId, kindFilter }: CostBreakdownProps) {
  const [range, setRange] = useState<DateRange>('30d');
  const kind = telemetryRequestKind(kindFilter);

  const request = useMemo(() => {
    if (range === 'all') return { companyId, kind };
    return { companyId, ...usageWindow(Date.now(), RANGE_DAYS[range]), kind };
  }, [companyId, kind, range]);

  const query = useCostBreakdown(request);
  const rows = useMemo(
    () => (query.data ?? []).map((row) => ({ ...row, spend: Number.parseFloat(row.costUsd) })),
    [query.data],
  );

  const providers = useMemo(() => {
    const spendByProvider = new Map<string, number>();
    for (const row of rows) {
      spendByProvider.set(row.provider, (spendByProvider.get(row.provider) ?? 0) + row.spend);
    }
    return [...spendByProvider]
      .map(([provider, spend]) => ({ key: provider, name: provider, spend }))
      .sort((a, b) => b.spend - a.spend);
  }, [rows]);

  const totalSpend = rows.reduce((sum, row) => sum + row.spend, 0);
  const missing = unpricedNote(
    rows.reduce((sum, row) => sum + row.unpricedRuns, 0),
    rows.filter((row) => row.unpricedRuns > 0).map((row) => row.model),
  );

  /** Figures stay on their readouts while the next period loads, so the row never jumps. */
  function total(value: string): string {
    if (query.isLoading) return 'Loading';
    return query.data ? value : 'Unavailable';
  }

  function detail(): ReactNode {
    if (query.isLoading) {
      return (
        <div className="rack" data-telemetry-cost-state="loading">
          <ViewState state="loading" title="Loading cost telemetry" />
        </div>
      );
    }
    if (!query.data) {
      return (
        <div className="rack" data-telemetry-cost-state="error">
          <ViewState
            state="error"
            title="Cost telemetry could not load"
            description="The spend history could not be read. Your data is not affected."
            action={
              <Button variant="outline" size="xs" onClick={() => void query.refetch()}>
                Retry
              </Button>
            }
          />
        </div>
      );
    }
    if (rows.length === 0) {
      return (
        <div className="rack" data-telemetry-cost-state="empty">
          <ViewState
            state="empty"
            title="No runs in this period"
            description="Pick a longer period, or a different run kind."
          />
        </div>
      );
    }
    return (
      <>
        {totalSpend > 0 ? (
          <div className="rack-row xl:grid-cols-2">
            <Plate title="Spend by provider">
              <SpendBars bars={providers} />
            </Plate>
            <Plate title="Spend by model">
              <SpendBars
                bars={rows.map((row) => ({
                  key: `${row.provider}/${row.model}`,
                  name: row.model,
                  detail: row.provider,
                  spend: row.spend,
                }))}
              />
            </Plate>
          </div>
        ) : null}
        <Plate title="Every model">
          <Glass className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col">Provider</th>
                  <th scope="col" className="num">
                    Runs
                  </th>
                  <th scope="col" className="num">
                    Tokens
                  </th>
                  <th scope="col" className="num">
                    Spend
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.provider}/${row.model}`}>
                    <td>{row.model}</td>
                    <td className="text-muted-foreground">{row.provider}</td>
                    <td className="num">{row.totalRuns.toLocaleString()}</td>
                    <td className="num">{row.totalTokens.toLocaleString()}</td>
                    <td className="num">{rowSpend(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Glass>
        </Plate>
      </>
    );
  }

  return (
    <div className="rack">
      <Plate
        title="Totals"
        action={
          <Segmented label="Period" options={RANGE_OPTIONS} value={range} onChange={setRange} />
        }
      >
        <div className="grid grid-cols-2 gap-6 xl:grid-cols-4">
          <Readout label="Spend" value={total(formatUsd(totalSpend))} />
          <Readout
            label="Runs"
            value={total(rows.reduce((sum, row) => sum + row.totalRuns, 0).toLocaleString())}
          />
          <Readout
            label="Tokens"
            value={total(formatCompact(rows.reduce((sum, row) => sum + row.totalTokens, 0)))}
          />
          <Readout label="Models used" value={total(String(rows.length))} />
        </div>
        {missing ? <p className="mt-4 text-body-sm text-hold">{missing}</p> : null}
      </Plate>
      {detail()}
    </div>
  );
}
