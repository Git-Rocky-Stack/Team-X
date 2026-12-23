import type { DashboardQueueRow } from '../dashboard-queue-projections.js';

import { DashboardPanel, PanelLink } from './panel.js';

import { Glass, Lamp } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { employeeStatus } from '@/lib/employee-labels.js';
import { plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

/** Ticket load per employee, with whatever they are doing right now. */
export function EmployeeQueuesPanel({
  companyId,
  rows,
}: {
  companyId: string;
  rows: readonly DashboardQueueRow[];
}) {
  const ticketsQuery = useTickets(companyId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setSelectedEmployee = useAppStore((state) => state.setSelectedEmployee);

  return (
    <DashboardPanel
      id="employee-queues"
      title="Employee queues"
      count={rows.length > 0 ? plural(rows.length, 'employee') : undefined}
      action={
        <PanelLink
          label="Tickets"
          ariaLabel="Open all tickets"
          onClick={() => setActiveView('tickets')}
        />
      }
      query={ticketsQuery}
      empty={
        rows.length === 0
          ? { title: 'No employees yet', description: 'Hire someone from the team rail to start.' }
          : null
      }
    >
      <Glass className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Employee</th>
              <th scope="col" className="num">
                Open
              </th>
              <th scope="col" className="num">
                Active
              </th>
              <th scope="col" className="num">
                Blocked
              </th>
              <th scope="col" className="num">
                Done
              </th>
              <th scope="col">
                <span className="sr-only">Chat</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { idle, lamp } = employeeStatus(row.liveStatus);
              return (
                <tr key={row.employeeId} data-dashboard-queue-row={row.employeeId}>
                  <td className="w-full">
                    <div className="flex items-center gap-2">
                      <span>{row.name}</span>
                      {idle ? null : <Lamp {...lamp} />}
                    </div>
                    <div className="line-clamp-1 text-caption text-muted-foreground">
                      {row.liveActivity ?? row.title}
                    </div>
                  </td>
                  <td className="num">{row.counts.open}</td>
                  <td className="num">{row.counts.inProgress}</td>
                  <td className={row.counts.blocked > 0 ? 'num text-hold' : 'num'}>
                    {row.counts.blocked}
                  </td>
                  <td className="num">{row.counts.done}</td>
                  <td className="num">
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`Open chat with ${row.name}`}
                      onClick={() => setSelectedEmployee(row.employeeId)}
                    >
                      Chat
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Glass>
    </DashboardPanel>
  );
}
