import type {
  AgentImprovementRecommendation,
  AgentImprovementRunResult,
  AgentImprovementRunSummary,
  Ticket,
} from '@team-x/shared-types';

import { LoadError } from './load-error.js';
import { useOpenTicket } from './use-open-ticket.js';

import { Lamp, Plate, SubviewState, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useAgentImprovement, useRunAgentImprovement } from '@/hooks/use-agent-improvement.js';
import { formatRelative, plural } from '@/lib/format.js';
import { PRIORITIES, TICKET_STATUSES, isRaisedPriority, workLabel } from '@/lib/work-labels.js';

function TicketRow({ ticket, onOpen }: { ticket: Ticket; onOpen: (ticketId: string) => void }) {
  const status = workLabel(TICKET_STATUSES, ticket.status);
  const priority = workLabel(PRIORITIES, ticket.priority);
  return (
    <button
      type="button"
      aria-label={`Open ${ticket.title}`}
      onClick={() => onOpen(ticket.id)}
      className="display-row py-3"
      data-agent-improvement-ticket={ticket.id}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-strong">{ticket.title}</span>
        <span className="block text-caption text-muted-foreground">
          Opened {formatRelative(ticket.createdAt).toLowerCase()}
        </span>
      </span>
      {isRaisedPriority(ticket.priority) ? (
        <Lamp label={priority.label} tone={priority.tone} />
      ) : null}
      {ticket.status === 'open' ? null : <Lamp label={status.label} tone={status.tone} />}
    </button>
  );
}

function outcome({ createdTicketId, existingTicketId }: AgentImprovementRecommendation) {
  if (createdTicketId) return <Lamp label="Ticket opened" tone="go" />;
  if (existingTicketId) return <Lamp label="Already open" />;
  return <Lamp label="No ticket" />;
}

function ScanResult({
  result,
  onOpen,
}: { result: AgentImprovementRunResult; onOpen: (ticketId: string) => void }) {
  return (
    <Plate
      title="This scan"
      note={`${plural(result.inspectedEventCount, 'event')} and ${plural(result.inspectedTicketCount, 'ticket')} read`}
      data-agent-improvement-run-result=""
    >
      {result.recommendations.length === 0 ? (
        <SubviewState state="empty" title="No new pattern found" />
      ) : (
        <div className="glass divide-y divide-hairline">
          {result.recommendations.map((recommendation) => {
            const ticketId = recommendation.createdTicketId ?? recommendation.existingTicketId;
            return (
              <button
                key={recommendation.id}
                type="button"
                disabled={!ticketId}
                onClick={() => {
                  if (ticketId) onOpen(ticketId);
                }}
                className="display-row"
                data-agent-improvement-recommendation={recommendation.id}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm">{recommendation.title}</span>
                  <span className="block text-caption text-muted-foreground">
                    Seen {plural(recommendation.sourceCount, 'time')}
                  </span>
                </span>
                {outcome(recommendation)}
              </button>
            );
          })}
        </div>
      )}
    </Plate>
  );
}

function ScanRow({ run }: { run: AgentImprovementRunSummary }) {
  return (
    <div className="display-row" data-agent-improvement-run={run.eventId}>
      <span className="min-w-0 flex-1">
        <span className="block text-body-sm">{formatRelative(run.ranAt)}</span>
        <span className="block text-caption text-muted-foreground">
          {plural(run.recommendationCount, 'pattern')} in {plural(run.inspectedEventCount, 'event')}{' '}
          and {plural(run.inspectedTicketCount, 'ticket')}
        </span>
      </span>
      {run.createdTicketCount > 0 ? (
        <Lamp label={`${plural(run.createdTicketCount, 'ticket')} opened`} tone="go" />
      ) : null}
    </div>
  );
}

export function AgentImprovementPanel({ companyId }: { companyId: string }) {
  const improvement = useAgentImprovement(companyId);
  const scan = useRunAgentImprovement(companyId);
  const openTicket = useOpenTicket();

  if (improvement.isLoading) return <ViewState state="loading" title="Loading fixes" />;
  if (!improvement.data) {
    return (
      <LoadError
        title="Fixes could not be loaded"
        error={improvement.error}
        onRetry={() => void improvement.refetch()}
      />
    );
  }

  const { openTickets, openTicketCount, recentRuns } = improvement.data;

  return (
    <div className="rack" data-agent-improvement-panel="">
      <Plate
        title="Open fixes"
        note={openTicketCount > 0 ? String(openTicketCount) : undefined}
        action={
          <>
            <Button
              size="xs"
              variant="outline"
              disabled={improvement.isFetching || scan.isPending}
              onClick={() => void improvement.refetch()}
            >
              Refresh
            </Button>
            <Button size="xs" disabled={scan.isPending} onClick={() => scan.mutate()}>
              {scan.isPending ? 'Scanning…' : 'Scan Now'}
            </Button>
          </>
        }
        bodyClassName="space-y-3"
      >
        {openTickets.length === 0 ? (
          <SubviewState
            state="empty"
            title="No fixes are open"
            description="Scan recent work. Each repeated failure or stalled ticket opens one."
          />
        ) : (
          <div className="glass divide-y divide-hairline">
            {openTickets.map((ticket) => (
              <TicketRow key={ticket.id} ticket={ticket} onOpen={openTicket} />
            ))}
          </div>
        )}
        <FormError error={scan.error} />
      </Plate>

      {scan.data ? <ScanResult result={scan.data} onOpen={openTicket} /> : null}

      {recentRuns.length > 0 ? (
        <Plate title="Past scans">
          <div className="glass divide-y divide-hairline">
            {recentRuns.map((run) => (
              <ScanRow key={run.eventId} run={run} />
            ))}
          </div>
        </Plate>
      ) : null}
    </div>
  );
}
