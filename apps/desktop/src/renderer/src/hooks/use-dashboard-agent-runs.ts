import type { DashboardEvent } from '@team-x/shared-types';
import { useEffect, useState } from 'react';

import { useRecentRuns } from './use-telemetry.js';

import {
  type DashboardAgentRun,
  MAX_RUNS,
  mergeDashboardAgentRuns,
  projectTelemetryRecentRuns,
  reduceDashboardAgentRuns,
} from '@/features/dashboard/agent-runs-projections.js';
import { errorMessage } from '@/lib/errors.js';
import { ipc } from '@/lib/ipc.js';

export interface UseDashboardAgentRunsResult {
  runs: DashboardAgentRun[];
  isLoading: boolean;
  isError: boolean;
  hasHistoryWarning: boolean;
  errorMessage: string | null;
  retry: () => Promise<unknown>;
}

export function useDashboardAgentRuns(companyId: string | null): UseDashboardAgentRunsResult {
  const [runs, setRuns] = useState<DashboardAgentRun[]>([]);
  const recentRunsQuery = useRecentRuns(
    companyId
      ? {
          companyId,
          kind: 'agentic',
          limit: MAX_RUNS,
        }
      : null,
  );

  useEffect(() => {
    setRuns([]);
    if (!companyId) return;

    const unsubscribe = ipc.events.onDashboard((event: DashboardEvent) => {
      if (event.companyId !== companyId) return;
      setRuns((previous) => reduceDashboardAgentRuns(previous, event));
    });

    return unsubscribe;
  }, [companyId]);

  // After the effect that empties the list: runs already in the cache arrive in the same pass.
  useEffect(() => {
    if (!recentRunsQuery.data) return;
    setRuns((previous) =>
      mergeDashboardAgentRuns(projectTelemetryRecentRuns(recentRunsQuery.data), previous),
    );
  }, [recentRunsQuery.data]);

  return {
    runs,
    isLoading: recentRunsQuery.isLoading && runs.length === 0,
    isError: recentRunsQuery.isError && runs.length === 0,
    hasHistoryWarning: recentRunsQuery.isError && runs.length > 0,
    errorMessage: recentRunsQuery.isError ? errorMessage(recentRunsQuery.error) : null,
    retry: () => recentRunsQuery.refetch(),
  };
}
