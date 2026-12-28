import { type DashboardAgentRun, formatAgentRunPhase } from '../agent-runs-projections.js';

import { DashboardPanel, PanelLink } from './panel.js';

import { Glass, Lamp, type LampTone } from '@/components/console/index.js';
import type { UseDashboardAgentRunsResult } from '@/hooks/use-dashboard-agent-runs.js';
import { formatCost } from '@/lib/cost.js';
import { formatCompact, formatDuration, plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

const RUN_LAMP: Record<DashboardAgentRun['status'], { label: string; tone: LampTone }> = {
  running: { label: 'Running', tone: 'live' },
  completed: { label: 'Done', tone: 'go' },
  failed: { label: 'Failed', tone: 'fault' },
  // Someone did this on purpose, so it is not a fault.
  stopped: { label: 'Stopped', tone: 'off' },
};

/** A live run at zero may still turn out to have no price, so it is not called free yet. */
function runCost({ costUsd, costStatus }: DashboardAgentRun): string | null {
  if (costStatus === null && costUsd === 0) return null;
  return formatCost(costUsd, costStatus ?? 'known');
}

function runFacts(run: DashboardAgentRun): string {
  return [
    formatAgentRunPhase(run.latestPhase),
    run.stepCount > 0 ? plural(run.stepCount, 'step') : null,
    `${formatCompact(run.tokensIn + run.tokensOut)} tokens`,
    runCost(run),
  ]
    .filter(Boolean)
    .join(', ');
}

/** Recent agentic runs, updated step by step while one is in flight. */
export function AgentRunsPanel({ agentRuns }: { agentRuns: UseDashboardAgentRunsResult }) {
  const setDashboardSubview = useAppStore((state) => state.setDashboardSubview);
  const openThread = useAppStore((state) => state.openThread);
  const { runs, isLoading, isError, hasHistoryWarning, errorMessage, retry } = agentRuns;

  return (
    <DashboardPanel
      id="agent-runs"
      title="Agent runs"
      count={runs.length > 0 ? `${runs.length} recent` : undefined}
      action={
        <PanelLink
          label="Commands"
          ariaLabel="Open the command log"
          onClick={() => setDashboardSubview('commands')}
        />
      }
      query={{ isLoading, isError, error: errorMessage, refetch: retry }}
      empty={
        runs.length === 0
          ? {
              title: 'No commands run yet',
              description: 'Press Ctrl K and ask for something. Its steps appear here as it works.',
            }
          : null
      }
    >
      {hasHistoryWarning ? (
        <p role="alert" className="mb-3 text-body-sm text-fault">
          Showing live runs only. {errorMessage ?? 'The run history did not refresh.'}{' '}
          <button type="button" className="underline underline-offset-4" onClick={() => retry()}>
            Retry
          </button>
        </p>
      ) : null}
      <Glass className="overflow-hidden">
        <ul>
          {runs.map((run) => (
            <li key={run.runId} className="border-b border-hairline last:border-b-0">
              <button
                type="button"
                aria-label={`Open Copilot thread for ${run.label}`}
                onClick={() =>
                  openThread({
                    threadId: run.threadId,
                    isAgentThread: false,
                    isCopilotThread: true,
                    employeeId: null,
                  })
                }
                className="display-row"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm">{run.label}</span>
                  <span className="block truncate text-caption text-muted-foreground">
                    {run.failureReason ?? runFacts(run)}
                  </span>
                </span>
                {run.durationMs ? (
                  <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                    {formatDuration(run.durationMs)}
                  </span>
                ) : null}
                <Lamp {...RUN_LAMP[run.status]} />
              </button>
            </li>
          ))}
        </ul>
      </Glass>
    </DashboardPanel>
  );
}
