import type { Employee, Routine } from '@team-x/shared-types';
import { useId } from 'react';

import { formatSchedule } from './routine-draft.js';
import { RoutineRuns } from './routine-runs.js';

import {
  DetailBody,
  DetailFacts,
  DetailHeader,
  DetailSection,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { RichText } from '@/components/ui/rich-text.js';
import { Switch } from '@/components/ui/switch.js';
import { useDeleteRoutine, useRunRoutineNow, useUpdateRoutine } from '@/hooks/use-routines.js';
import { formatDateTime } from '@/lib/format.js';
import { PRIORITIES, workLabel } from '@/lib/work-labels.js';

interface RoutineDetailProps {
  routine: Routine;
  employees: readonly Employee[];
  onEdit: () => void;
  onClose: () => void;
}

export function RoutineDetail({ routine, employees, onEdit, onClose }: RoutineDetailProps) {
  const switchId = useId();
  const update = useUpdateRoutine(routine.companyId);
  const remove = useDeleteRoutine(routine.companyId);
  const runNow = useRunRoutineNow(routine.companyId);
  const { workConfig: work } = routine;
  const assignee = employees.find((employee) => employee.id === work.assigneeId);

  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={routine.name}
        onClose={onClose}
        meta={formatSchedule(routine.schedule)}
        actions={
          <>
            <Button
              size="xs"
              disabled={runNow.isPending}
              onClick={() => runNow.mutate({ routineId: routine.id })}
            >
              {runNow.isPending ? 'Running…' : 'Run Now'}
            </Button>
            <Button size="xs" variant="outline" onClick={onEdit}>
              Edit
            </Button>
            <ConfirmButton
              label="Delete"
              confirmLabel="Delete routine"
              pendingLabel="Deleting…"
              pending={remove.isPending}
              onConfirm={() => remove.mutate(routine.id, { onSuccess: onClose })}
            />
          </>
        }
      />
      <DetailBody>
        <FormError error={runNow.error ?? remove.error} />
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={switchId} className="text-body-sm">
              Run on schedule
            </label>
            <Switch
              id={switchId}
              checked={routine.enabled}
              disabled={update.isPending}
              onCheckedChange={(enabled) => update.mutate({ routineId: routine.id, enabled })}
            />
          </div>
          <FormError error={update.error} />
        </div>
        <DetailFacts
          facts={[
            {
              label: 'Next run',
              value: routine.enabled
                ? formatDateTime(routine.nextRunAt, 'Not scheduled')
                : 'Not while it is off',
            },
            { label: 'Last run', value: formatDateTime(routine.lastRunAt, 'Never') },
            { label: 'Opens the ticket', value: work.title },
            {
              label: 'Assigned to',
              value: work.assigneeId ? (assignee?.name ?? 'Former employee') : 'Nobody',
            },
            { label: 'Priority', value: workLabel(PRIORITIES, work.priority).label },
            { label: 'Labels', value: work.labels.join(', ') || 'None' },
          ]}
        />
        {work.description ? <RichText className="text-body">{work.description}</RichText> : null}
        <DetailSection title="Runs">
          <RoutineRuns companyId={routine.companyId} routineId={routine.id} />
        </DetailSection>
      </DetailBody>
    </div>
  );
}
