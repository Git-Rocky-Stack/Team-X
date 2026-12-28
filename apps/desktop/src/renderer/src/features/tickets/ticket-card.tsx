import type { Employee, Ticket } from '@team-x/shared-types';

import { parseLabels } from './ticket-labels.js';

import { Lamp } from '@/components/console/index.js';
import { formatDate } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { PRIORITIES, isRaisedPriority, workLabel } from '@/lib/work-labels.js';

interface TicketCardProps {
  ticket: Ticket;
  employees: Employee[];
  onClick: () => void;
}

export function TicketCard({ ticket, employees, onClick }: TicketCardProps) {
  const assignee = employees.find((employee) => employee.id === ticket.assigneeId);
  const labels = parseLabels(ticket.labelsJson);
  const overdue = ticket.dueAt !== null && ticket.status !== 'done' && ticket.dueAt < Date.now();
  const priority = workLabel(PRIORITIES, ticket.priority);

  return (
    <button
      type="button"
      onClick={onClick}
      className="pad w-full space-y-2 p-3 text-left"
      data-ticket-card={ticket.id}
    >
      <span className="line-clamp-3 text-body-sm text-foreground">{ticket.title}</span>
      <span className="flex items-baseline justify-between gap-3 text-caption text-muted-foreground">
        <span className="truncate">{assignee?.name ?? 'Unassigned'}</span>
        {ticket.dueAt ? (
          <span className={cn('shrink-0', overdue && 'text-fault')}>
            {overdue ? 'Overdue' : `Due ${formatDate(ticket.dueAt)}`}
          </span>
        ) : null}
      </span>
      {isRaisedPriority(ticket.priority) || labels.length > 0 ? (
        <span className="flex items-center gap-2 text-caption text-muted-foreground">
          {isRaisedPriority(ticket.priority) ? (
            <Lamp label={priority.label} tone={priority.tone} />
          ) : null}
          <span className="truncate">{labels.join(', ')}</span>
        </span>
      ) : null}
    </button>
  );
}
