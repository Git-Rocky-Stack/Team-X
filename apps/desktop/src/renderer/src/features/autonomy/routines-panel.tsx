import type { Routine } from '@team-x/shared-types';
import { useMemo, useState } from 'react';

import { LoadError } from './load-error.js';
import { RoutineDetail } from './routine-detail.js';
import { formatSchedule } from './routine-draft.js';
import { RoutineFormDialog } from './routine-form-dialog.js';
import { RoutineRuns } from './routine-runs.js';

import { Lamp, Plate, SubviewState, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useEmployees } from '@/hooks/use-employees.js';
import { useRoutines } from '@/hooks/use-routines.js';
import { formatDateTime } from '@/lib/format.js';

function RoutineRow({
  routine,
  assignee,
  onOpen,
}: { routine: Routine; assignee: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="display-row py-3"
      data-routine-card={routine.id}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-strong">{routine.name}</span>
        <span className="block truncate text-caption text-muted-foreground">
          {formatSchedule(routine.schedule)}, assigned to {assignee}
        </span>
      </span>
      {routine.lastRunStatus === 'error' ? <Lamp label="Last run failed" tone="fault" /> : null}
      {routine.lastRunStatus === 'running' ? <Lamp label="Running" tone="live" /> : null}
      {routine.enabled ? (
        <span className="shrink-0 text-right text-body-sm">
          <span className="block text-caption text-muted-foreground">Next run</span>
          {formatDateTime(routine.nextRunAt, 'Not scheduled')}
        </span>
      ) : (
        <Lamp label="Off" />
      )}
    </button>
  );
}

export function RoutinesPanel({ companyId }: { companyId: string }) {
  const routines = useRoutines(companyId);
  const { data: employees = [] } = useEmployees(companyId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ routine: Routine | null } | null>(null);
  const names = useMemo(
    () => new Map((routines.data ?? []).map((routine) => [routine.id, routine.name])),
    [routines.data],
  );

  if (routines.isLoading) return <ViewState state="loading" title="Loading routines" />;
  if (!routines.data) {
    return (
      <LoadError
        title="Routines could not be loaded"
        error={routines.error}
        onRetry={() => void routines.refetch()}
      />
    );
  }

  const assigneeName = ({ workConfig }: Routine) =>
    workConfig.assigneeId
      ? (employees.find((employee) => employee.id === workConfig.assigneeId)?.name ??
        'a former employee')
      : 'nobody';
  const open = routines.data.find((routine) => routine.id === openId) ?? null;

  return (
    <div className="rack" data-routines-panel="">
      <Plate
        title="Schedule"
        note={routines.data.length > 0 ? String(routines.data.length) : undefined}
        action={
          <Button size="xs" onClick={() => setForm({ routine: null })}>
            Create Routine
          </Button>
        }
      >
        {routines.data.length === 0 ? (
          <SubviewState
            state="empty"
            title="No routines yet"
            description="Create one for work that comes round again: triage, reviews, reports."
          />
        ) : (
          <div className="glass divide-y divide-hairline">
            {routines.data.map((routine) => (
              <RoutineRow
                key={routine.id}
                routine={routine}
                assignee={assigneeName(routine)}
                onOpen={() => setOpenId(routine.id)}
              />
            ))}
          </div>
        )}
      </Plate>

      <Plate title="Recent runs">
        <RoutineRuns companyId={companyId} names={names} />
      </Plate>

      <DetailSheet
        open={open !== null}
        onClose={() => setOpenId(null)}
        label="Routine"
        description="Schedule, ticket and run history for one routine."
      >
        {open ? (
          <RoutineDetail
            routine={open}
            employees={employees}
            onEdit={() => {
              setOpenId(null);
              setForm({ routine: open });
            }}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </DetailSheet>

      {form ? (
        <RoutineFormDialog
          routine={form.routine}
          companyId={companyId}
          employees={employees}
          onClose={() => setForm(null)}
        />
      ) : null}
    </div>
  );
}
