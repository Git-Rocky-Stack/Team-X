import type { Employee } from '@team-x/shared-types';

import {
  type DashboardRuntimeOperationsSummary,
  type DashboardRuntimeSessionRow,
  summarizeRuntimeOperationsForDashboard,
} from '../runtime-operations-projections.js';

import { DashboardPanel, PanelLink } from './panel.js';

import { Glass, Lamp, type LampTone, Readout } from '@/components/console/index.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { useRuntimeOperations } from '@/hooks/use-runtime-operations.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { errorMessage } from '@/lib/errors.js';
import { formatRelative, humanize, plural } from '@/lib/format.js';

const STATE_LAMP: Record<
  DashboardRuntimeOperationsSummary['stateTone'],
  { label: string; tone: LampTone }
> = {
  default: { label: 'Idle', tone: 'off' },
  accent: { label: 'Running', tone: 'live' },
  warning: { label: 'Waiting', tone: 'hold' },
  danger: { label: 'Fault', tone: 'fault' },
};

function sessionLamp(status: DashboardRuntimeSessionRow['status']): {
  label: string;
  tone: LampTone;
} {
  if (status === 'working') return { label: 'Working', tone: 'live' };
  if (status === 'blocked' || status === 'stale')
    return { label: status === 'stale' ? 'Stale' : 'Blocked', tone: 'hold' };
  if (status === 'failed' || status === 'offline')
    return { label: status === 'offline' ? 'Offline' : 'Failed', tone: 'fault' };
  return { label: 'Idle', tone: 'off' };
}

/** External agents: who is connected, what they hold, and whether they still answer. */
export function RuntimeOperationsPanel({
  companyId,
  employees,
  onOpenRuntimes,
}: {
  companyId: string;
  employees: readonly Employee[];
  onOpenRuntimes: () => void;
}) {
  const runtimesQuery = useRuntimeOperations(companyId);
  const { data: tickets = [] } = useTickets(companyId);
  const { data: everyone = employees } = useEveryEmployee(companyId);
  const summary = summarizeRuntimeOperationsForDashboard(runtimesQuery.data);

  /** What a session is working on, in names rather than ids. */
  function describe(session: DashboardRuntimeSessionRow): string {
    const employee = everyone.find((entry) => entry.id === session.employeeId);
    const ticket = tickets.find((entry) => entry.id === session.currentTicketId);
    const name = employee?.name ?? 'Former employee';
    return ticket ? `${name}, on ${ticket.title}` : name;
  }

  return (
    <DashboardPanel
      id="runtime-operations"
      title="External runtimes"
      action={
        <>
          {summary.budgetBlockedCount > 0 ? (
            <span data-dashboard-runtime-budget-blocks="">
              <Lamp label="Budget" tone="hold" />
            </span>
          ) : null}
          {summary.sessionCount > 0 ? <Lamp {...STATE_LAMP[summary.stateTone]} /> : null}
          <PanelLink label="Runtimes" ariaLabel="Open Autonomy runtimes" onClick={onOpenRuntimes} />
        </>
      }
      query={runtimesQuery}
      empty={
        summary.sessionCount === 0
          ? {
              title: 'No external runtime connected',
              description: 'Employees are running on the built-in runtime.',
            }
          : null
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Readout
            label="Sessions"
            value={String(summary.sessionCount)}
            hint={`${summary.workingSessionCount} working`}
          />
          <Readout
            label="Need attention"
            value={String(summary.attentionCount)}
            tone={
              summary.stateTone === 'danger'
                ? 'fault'
                : summary.attentionCount > 0
                  ? 'hold'
                  : undefined
            }
            hint={plural(summary.missingHeartbeatCount, 'missing heartbeat')}
          />
          <Readout
            label="Checkouts"
            value={String(summary.activeCheckoutCount)}
            hint={plural(summary.checkoutBlockedCount, 'conflict')}
          />
          <Readout label="Last heartbeat" value={formatRelative(summary.latestHeartbeatAt)} />
        </div>
        <Glass className="overflow-hidden">
          <ul data-dashboard-runtime-session-list="">
            {summary.recentSessions.map((session) => (
              <li
                key={session.id}
                data-dashboard-runtime-session={session.id}
                className="display-row border-b border-hairline last:border-b-0"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm">{describe(session)}</span>
                  <span className="block truncate text-caption text-muted-foreground">
                    {session.failureReason
                      ? errorMessage(session.failureReason)
                      : `${humanize(session.adapterKind)}, heartbeat ${formatRelative(session.lastHeartbeatAt).toLowerCase()}${session.workspaceManaged ? ', isolated workspace' : ''}`}
                  </span>
                </span>
                <Lamp {...sessionLamp(session.status)} />
              </li>
            ))}
          </ul>
        </Glass>
      </div>
    </DashboardPanel>
  );
}
