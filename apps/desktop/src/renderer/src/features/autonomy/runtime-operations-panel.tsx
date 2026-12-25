import type { RuntimeSession, RuntimeSessionStatus, TicketCheckout } from '@team-x/shared-types';

import { LoadError } from './load-error.js';
import { runtimeKindLabel } from './runtime-labels.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { useRuntimeOperations } from '@/hooks/use-runtime-operations.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { errorMessage } from '@/lib/errors.js';
import { formatRelative, formatTime } from '@/lib/format.js';

const SESSION_STATUS: Record<RuntimeSessionStatus, { label: string; tone: LampTone }> = {
  starting: { label: 'Starting', tone: 'live' },
  idle: { label: 'Idle', tone: 'off' },
  working: { label: 'Working', tone: 'live' },
  blocked: { label: 'Blocked', tone: 'hold' },
  stale: { label: 'Not responding', tone: 'hold' },
  offline: { label: 'Offline', tone: 'fault' },
  failed: { label: 'Failed', tone: 'fault' },
  ended: { label: 'Ended', tone: 'off' },
};

type NameOf = (id: string) => string;

function SessionRow({
  session,
  employeeName,
  ticketTitle,
}: { session: RuntimeSession; employeeName: NameOf; ticketTitle: NameOf }) {
  const status = SESSION_STATUS[session.status];
  const place = session.workspacePath ?? session.endpointUrl;
  return (
    <div className="display-row py-3" data-runtime-session={session.id}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-strong">
          {employeeName(session.employeeId)}
          {session.currentTicketId ? ` on ${ticketTitle(session.currentTicketId)}` : ''}
        </span>
        <span className="block text-caption text-muted-foreground">
          {runtimeKindLabel(session.adapterKind)}, heartbeat{' '}
          {formatRelative(session.lastHeartbeatAt).toLowerCase()}
        </span>
        {place ? (
          <span className="block break-all text-code-sm text-muted-foreground">{place}</span>
        ) : null}
        {/* A stale session's reason only repeats its lamp. */}
        {session.failureReason && session.status !== 'stale' ? (
          <span className="block break-words text-caption text-hold">
            {errorMessage(session.failureReason)}
          </span>
        ) : null}
      </span>
      <Lamp label={status.label} tone={status.tone} />
    </div>
  );
}

function CheckoutRow({
  checkout,
  employeeName,
  ticketTitle,
}: { checkout: TicketCheckout; employeeName: NameOf; ticketTitle: NameOf }) {
  return (
    <div className="display-row" data-runtime-checkout={checkout.id}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-sm">{ticketTitle(checkout.ticketId)}</span>
        <span className="block text-caption text-muted-foreground">
          Held by {employeeName(checkout.employeeId)} until {formatTime(checkout.expiresAt)}
        </span>
      </span>
    </div>
  );
}

/** Live external sessions, and the tickets they hold so nobody else picks them up. */
export function RuntimeOperationsPanel({ companyId }: { companyId: string }) {
  const operations = useRuntimeOperations(companyId);
  const { data: employees = [] } = useEveryEmployee(companyId);
  const { data: tickets = [] } = useTickets(companyId);
  const employeeName: NameOf = (id) =>
    employees.find((employee) => employee.id === id)?.name ?? 'Former employee';
  const ticketTitle: NameOf = (id) =>
    tickets.find((ticket) => ticket.id === id)?.title ?? 'a deleted ticket';

  function body() {
    if (operations.isLoading) return <SubviewState state="loading" title="Loading sessions" />;
    // It polls: after a good read, one failed refresh keeps the last picture up.
    if (!operations.data) {
      return (
        <LoadError
          inPlate
          title="Live sessions could not be loaded"
          error={operations.error}
          onRetry={() => void operations.refetch()}
        />
      );
    }
    const { sessions, activeCheckouts } = operations.data;
    if (sessions.length === 0 && activeCheckouts.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="Nothing is running outside Team-X"
          description="Sessions on command line, HTTP and coding agent runtimes appear here while they work."
        />
      );
    }
    return (
      <>
        {sessions.length > 0 ? (
          <div className="glass divide-y divide-hairline">
            {sessions.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                employeeName={employeeName}
                ticketTitle={ticketTitle}
              />
            ))}
          </div>
        ) : null}
        {activeCheckouts.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-silk text-muted-foreground">Tickets held</h3>
            <div className="glass divide-y divide-hairline">
              {activeCheckouts.map((checkout) => (
                <CheckoutRow
                  key={checkout.id}
                  checkout={checkout}
                  employeeName={employeeName}
                  ticketTitle={ticketTitle}
                />
              ))}
            </div>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <Plate title="Running now" bodyClassName="space-y-4" data-runtime-operations-panel="">
      {body()}
    </Plate>
  );
}
