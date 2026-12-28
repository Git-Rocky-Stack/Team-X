import { DashboardPanel, PanelLink } from './panel.js';

import { Readout } from '@/components/console/index.js';
import { useCompanyStats } from '@/hooks/use-telemetry.js';
import { formatSpend } from '@/lib/cost.js';
import { formatCompact, formatDuration } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

export function TelemetrySnapshotPanel({ companyId }: { companyId: string }) {
  const statsQuery = useCompanyStats({ companyId });
  const setActiveView = useAppStore((state) => state.setActiveView);
  const stats = statsQuery.data;

  return (
    <DashboardPanel
      id="telemetry-snapshot"
      title="Telemetry, all time"
      action={
        <PanelLink
          label="Telemetry"
          ariaLabel="Open full telemetry"
          onClick={() => setActiveView('telemetry')}
        />
      }
      query={statsQuery}
      empty={
        !stats || stats.totalRuns === 0
          ? {
              title: 'No completed runs yet',
              description: 'Runs, spend, and latency appear once work finishes.',
            }
          : null
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Readout label="Runs" value={formatCompact(stats?.totalRuns)} />
        <Readout label="Tokens" value={formatCompact(stats?.totalTokens)} />
        <Readout label="Average latency" value={formatDuration(stats?.avgLatencyMs)} />
        <Readout
          label="Spend"
          value={formatSpend(Number(stats?.totalCostUsd ?? 0), stats?.unpricedRuns ?? 0)}
        />
      </div>
    </DashboardPanel>
  );
}
