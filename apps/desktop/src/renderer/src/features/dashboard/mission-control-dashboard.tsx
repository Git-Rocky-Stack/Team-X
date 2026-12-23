import { useQueryClient } from '@tanstack/react-query';
import type { Company, Employee } from '@team-x/shared-types';
import { useEffect } from 'react';

import {
  projectDashboardQueueRows,
  summarizeDashboardQueues,
} from './dashboard-queue-projections.js';
import { AgentRunsPanel } from './mission-control/agent-runs-panel.js';
import { EmployeeQueuesPanel } from './mission-control/employee-queues-panel.js';
import { RecentCommandsPanel } from './mission-control/recent-commands-panel.js';
import { RuntimeOperationsPanel } from './mission-control/runtime-operations-panel.js';
import { TelemetrySnapshotPanel } from './mission-control/telemetry-snapshot-panel.js';
import { useDashboardAgentRuns } from './use-dashboard-agent-runs.js';
import { useDashboardLayoutPreferences } from './use-dashboard-layout-preferences.js';

import { LatchPad, Plate, Readout, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { CopilotDashboardWidget } from '@/features/copilot/copilot-dashboard-widget.js';
import { ProactiveControls } from '@/features/proactive/proactive-controls.js';
import { useApprovals } from '@/hooks/use-approvals.js';
import { useBudgetOverview } from '@/hooks/use-budgets.js';
import { useTicketEventSync, useTickets } from '@/hooks/use-tickets.js';
import { plural } from '@/lib/format.js';
import { ipc } from '@/lib/ipc.js';
import { cn } from '@/lib/utils.js';
import { type AutonomySubview, useAppStore } from '@/store/app-store.js';

interface MissionControlDashboardProps {
  companyId: string | null;
  company: Company | null;
  employees: Employee[];
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}

/** Commands also run from the palette and Copilot, so the log follows events, not clicks. */
function useCommandHistorySync(companyId: string | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!companyId) return;
    return ipc.events.onDashboard((event) => {
      if (event.companyId === companyId && event.type === 'command.executed') {
        queryClient.invalidateQueries({ queryKey: ['command-history', companyId] });
      }
    });
  }, [companyId, queryClient]);
}

/** A count that is honest about not being known yet. */
function readout(query: { isLoading: boolean; isError: boolean }, value: number | string): string {
  if (query.isLoading) return 'Loading';
  return query.isError ? 'Unknown' : String(value);
}

export function MissionControlDashboard({
  companyId,
  company,
  employees,
  isLoading = false,
  isError = false,
  onRetry,
}: MissionControlDashboardProps) {
  const employeeLive = useAppStore((state) => state.employeeLive);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setAutonomySubview = useAppStore((state) => state.setAutonomySubview);
  const setDashboardSubview = useAppStore((state) => state.setDashboardSubview);

  useTicketEventSync(companyId);
  useCommandHistorySync(companyId);

  const agentRuns = useDashboardAgentRuns(companyId);
  const ticketsQuery = useTickets(companyId);
  const approvalsQuery = useApprovals(companyId, undefined, 'pending');
  const { data: budgets } = useBudgetOverview(companyId);
  const { layout, layoutDirty, isSaving, error, setPanelVisible, resetPanels } =
    useDashboardLayoutPreferences(company);

  function openAutonomy(subview: AutonomySubview) {
    setAutonomySubview(subview);
    setActiveView('autonomy');
  }

  if (isLoading || isError || !companyId) {
    return (
      <section className="rack" data-dashboard-mission-control="">
        {isLoading ? (
          <ViewState state="loading" title="Loading Mission Control" />
        ) : isError ? (
          <ViewState
            state="error"
            title="The team could not load"
            description="Mission Control needs the employee roster. Your data is not affected."
            action={
              onRetry ? (
                <Button type="button" variant="outline" onClick={onRetry}>
                  Retry
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ViewState
            state="empty"
            title="No workspace selected"
            description="Pick or create a workspace from the switcher at the top."
          />
        )}
      </section>
    );
  }

  const queueRows = projectDashboardQueueRows(employees, ticketsQuery.data ?? [], employeeLive);
  const queues = summarizeDashboardQueues(queueRows);
  const activeRuns = agentRuns.runs.filter((run) => run.status === 'running').length;
  const pendingApprovals = approvalsQuery.data?.length ?? 0;
  const budgetAlerts = (budgets?.warningCount ?? 0) + (budgets?.exceededCount ?? 0);

  return (
    <section className="rack" data-dashboard-mission-control="">
      <ViewHeader
        title="Mission Control"
        description={company?.settings?.mission || 'Live work across the team.'}
        actions={
          <>
            {isSaving ? (
              <output className="text-caption text-muted-foreground" aria-live="polite">
                Saving layout…
              </output>
            ) : null}
            <span className="text-caption text-muted-foreground">Show</span>
            <LatchPad
              on={layout.employeeQueues}
              data-dashboard-hero-toggle="employee-queues"
              aria-pressed={layout.employeeQueues}
              aria-label={`${layout.employeeQueues ? 'Hide' : 'Show'} Employee Queues panel`}
              onClick={() => setPanelVisible('employeeQueues', !layout.employeeQueues)}
              className="h-8 px-3"
            >
              Queues
            </LatchPad>
            <LatchPad
              on={layout.agentRuns}
              data-dashboard-hero-toggle="agent-runs"
              aria-pressed={layout.agentRuns}
              aria-label={`${layout.agentRuns ? 'Hide' : 'Show'} Agent Runs panel`}
              onClick={() => setPanelVisible('agentRuns', !layout.agentRuns)}
              className="h-8 px-3"
            >
              Agent runs
            </LatchPad>
            {layoutDirty ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={resetPanels}
                data-dashboard-reset-layout=""
                aria-label="Reset dashboard layout to the default"
              >
                Reset
              </Button>
            ) : null}
          </>
        }
      />
      {error ? (
        <Plate data-dashboard-layout-error="">
          <FormError error={error} />
        </Plate>
      ) : null}

      <Plate bodyClassName="grid grid-cols-4 gap-4">
        <Readout
          label="Live runs"
          value={readout(agentRuns, activeRuns)}
          hint={activeRuns > 0 ? 'In progress' : 'None in progress'}
          onClick={() => setDashboardSubview('commands')}
        />
        <Readout
          label="Open work"
          value={readout(ticketsQuery, queues.totalPressure)}
          hint={`Across ${plural(queues.employeesWithWork, 'employee')}`}
          onClick={() => setActiveView('tickets')}
        />
        <Readout
          label="Blocked"
          value={readout(ticketsQuery, queues.blocked)}
          tone={queues.blocked > 0 ? 'hold' : undefined}
          hint={queues.blocked > 0 ? 'Tickets need help' : 'Nothing is stuck'}
          onClick={() => setActiveView('tickets')}
        />
        <Readout
          label="Approvals"
          value={readout(approvalsQuery, pendingApprovals)}
          tone={pendingApprovals > 0 || budgetAlerts > 0 ? 'hold' : undefined}
          hint={budgetAlerts > 0 ? plural(budgetAlerts, 'budget alert') : 'Waiting on you'}
          onClick={() => openAutonomy('approvals')}
          data-dashboard-autonomy-badge="approvals"
        />
      </Plate>

      {layout.employeeQueues || layout.agentRuns ? (
        <div
          className={cn(
            'rack-row',
            layout.employeeQueues &&
              layout.agentRuns &&
              'xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]',
          )}
        >
          {layout.employeeQueues ? (
            <EmployeeQueuesPanel companyId={companyId} rows={queueRows} />
          ) : null}
          {layout.agentRuns ? <AgentRunsPanel agentRuns={agentRuns} /> : null}
        </div>
      ) : null}

      <RuntimeOperationsPanel
        companyId={companyId}
        employees={employees}
        onOpenRuntimes={() => openAutonomy('runtimes')}
      />

      <div className="rack-row xl:grid-cols-2">
        <CopilotDashboardWidget />
        <RecentCommandsPanel companyId={companyId} />
      </div>
      <div className="rack-row xl:grid-cols-2">
        <ProactiveControls companyId={companyId} />
        <TelemetrySnapshotPanel companyId={companyId} />
      </div>
    </section>
  );
}
