import type { RoutineRun, RoutineRunStatus } from '@team-x/shared-types';

import { LoadError } from './load-error.js';
import { useOpenTicket } from './use-open-ticket.js';

import { Lamp, type LampTone, SubviewState } from '@/components/console/index.js';
import { useRoutineRuns } from '@/hooks/use-routines.js';
import { errorMessage } from '@/lib/errors.js';
import { formatRelative, humanize } from '@/lib/format.js';

const ROUTINE_RUN_STATUS: Record<RoutineRunStatus, { label: string; tone: LampTone }> = {
  running: { label: 'Running', tone: 'live' },
  success: { label: 'Done', tone: 'go' },
  error: { label: 'Failed', tone: 'fault' },
};

function RunRow({ run, name }: { run: RoutineRun; name: string | null }) {
  const openTicket = useOpenTicket();
  const { ticketId } = run;
  const status = ROUTINE_RUN_STATUS[run.status];
  const started = `${humanize(run.reason)} run, ${formatRelative(run.startedAt).toLowerCase()}`;
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-sm">{name ?? started}</span>
        {name ? <span className="block text-caption text-muted-foreground">{started}</span> : null}
        {run.errorMessage ? (
          <span className="block break-words text-caption text-fault">
            {errorMessage(run.errorMessage)}
          </span>
        ) : null}
      </span>
      {ticketId ? <span className="text-caption text-muted-foreground">Open ticket</span> : null}
      <Lamp label={status.label} tone={status.tone} />
    </>
  );

  if (!ticketId) {
    return (
      <div className="display-row" data-routine-run={run.id}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="display-row"
      data-routine-run={run.id}
      onClick={() => openTicket(ticketId)}
    >
      {body}
    </button>
  );
}

interface RoutineRunsProps {
  companyId: string;
  /** Limits the list to one routine, whose name the caller already shows. */
  routineId?: string;
  names?: ReadonlyMap<string, string>;
}

/** Latest runs, newest first. A run that opened a ticket leads to it. */
export function RoutineRuns({ companyId, routineId, names }: RoutineRunsProps) {
  const runs = useRoutineRuns(companyId, routineId ?? null, 12);
  if (runs.isLoading) return <SubviewState state="loading" title="Loading runs" />;
  if (!runs.data) {
    return (
      <LoadError
        inPlate
        title="Runs could not be loaded"
        error={runs.error}
        onRetry={() => void runs.refetch()}
      />
    );
  }
  if (runs.data.length === 0) return <SubviewState state="empty" title="No runs yet" />;
  return (
    <div className="glass divide-y divide-hairline">
      {runs.data.map((run) => (
        <RunRow
          key={run.id}
          run={run}
          name={names ? (names.get(run.routineId) ?? 'Deleted routine') : null}
        />
      ))}
    </div>
  );
}
