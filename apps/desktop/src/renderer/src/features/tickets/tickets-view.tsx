import type { Employee, Ticket } from '@team-x/shared-types';
import { type ReactNode, useState } from 'react';

import { CreateTicketDialog } from './create-ticket-dialog.js';
import { TicketCard } from './ticket-card.js';
import { TicketDetailPanel } from './ticket-detail.js';

import { Board, Notice, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useTickets, useUpdateTicketStatus } from '@/hooks/use-tickets.js';
import { errorMessage } from '@/lib/errors.js';
import { plural } from '@/lib/format.js';
import { TICKET_STATUSES } from '@/lib/work-labels.js';
import { useAppStore } from '@/store/app-store.js';

interface TicketsViewProps {
  companyId: string | null;
  employees: Employee[];
}

/** What needs a person: blocked, critical and unowned work. Quiet when there is none. */
export function describeTickets(tickets: Ticket[]): string {
  const unfinished = tickets.filter((ticket) => ticket.status !== 'done');
  const attention = [
    [unfinished.filter((ticket) => ticket.status === 'blocked').length, 'blocked'],
    [unfinished.filter((ticket) => ticket.priority === 'critical').length, 'critical'],
    [unfinished.filter((ticket) => !ticket.assigneeId).length, 'unassigned'],
  ]
    .filter(([count]) => count !== 0)
    .map(([count, word]) => `${count} ${word}`);
  return [`${plural(unfinished.length, 'ticket')} to finish`, ...attention].join(', ').concat('.');
}

export function TicketsView({ companyId, employees }: TicketsViewProps) {
  const { data: tickets = [], isLoading, isError, refetch } = useTickets(companyId);
  const updateStatus = useUpdateTicketStatus();
  const activeTicketId = useAppStore((s) => s.activeTicketId);
  const setActiveTicketId = useAppStore((s) => s.setActiveTicketId);
  const [createOpen, setCreateOpen] = useState(false);

  function body(): { state: string; content: ReactNode } {
    if (companyId === null) {
      return {
        state: 'no-company',
        content: (
          <ViewState
            state="empty"
            title="No workspace selected"
            description="Choose a workspace to see its tickets."
          />
        ),
      };
    }
    if (isLoading) {
      return {
        state: 'loading',
        content: <ViewState state="loading" title="Loading tickets" />,
      };
    }
    if (isError) {
      return {
        state: 'error',
        content: (
          <ViewState
            state="error"
            title="Tickets could not be loaded"
            action={
              <Button size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ),
      };
    }
    if (tickets.length === 0) {
      return {
        state: 'empty',
        content: (
          <ViewState
            state="empty"
            title="No tickets yet"
            description="A ticket is one piece of work. Assign it and the employee starts on it."
          />
        ),
      };
    }
    return {
      state: 'ready',
      content: (
        <Board
          columns={TICKET_STATUSES}
          items={tickets}
          onMove={(ticket, status) => updateStatus.mutate({ ticketId: ticket.id, status })}
          renderCard={(ticket) => (
            <TicketCard
              ticket={ticket}
              employees={employees}
              onClick={() => setActiveTicketId(ticket.id)}
            />
          )}
        />
      ),
    };
  }

  const { state, content } = body();

  return (
    <div className="rack" data-tickets-view="" data-tickets-view-state={state}>
      <ViewHeader
        title="Tickets"
        description={
          state === 'ready'
            ? describeTickets(tickets)
            : 'Work for employees, from filed to finished.'
        }
        actions={
          <Button size="xs" onClick={() => setCreateOpen(true)} disabled={!companyId}>
            Create Ticket
          </Button>
        }
      />
      {content}
      {updateStatus.error ? (
        <Notice
          failed
          message={`The ticket was not moved. ${errorMessage(updateStatus.error)}`}
          onDismiss={updateStatus.reset}
        />
      ) : null}

      {/* The board needs the full width, so a ticket opens over it instead of beside it. */}
      <DetailSheet
        open={activeTicketId !== null}
        onClose={() => setActiveTicketId(null)}
        label="Ticket"
        description="Status, people, files and discussion for one ticket."
      >
        {activeTicketId ? (
          <TicketDetailPanel ticketId={activeTicketId} employees={employees} />
        ) : null}
      </DetailSheet>

      <CreateTicketDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        companyId={companyId}
        employees={employees}
      />
    </div>
  );
}
