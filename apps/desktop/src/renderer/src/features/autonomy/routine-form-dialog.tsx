import type { Employee, Routine, RoutineTriggerKind, TicketPriority } from '@team-x/shared-types';
import { useState } from 'react';

import {
  EMPTY_ROUTINE,
  type RoutineDraft,
  WEEKDAYS,
  buildSchedule,
  buildWorkConfig,
  draftFromRoutine,
  isRoutineDraftValid,
} from './routine-draft.js';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useCreateRoutine, useUpdateRoutine } from '@/hooks/use-routines.js';
import { PRIORITIES } from '@/lib/work-labels.js';

const TRIGGERS: readonly { value: RoutineTriggerKind; label: string }[] = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'interval', label: 'Every few minutes' },
];

interface RoutineFormDialogProps {
  /** The routine to change, or null to create one. Mount the dialog per edit: it reads this once. */
  routine: Routine | null;
  companyId: string;
  employees: readonly Employee[];
  onClose: () => void;
}

export function RoutineFormDialog({
  routine,
  companyId,
  employees,
  onClose,
}: RoutineFormDialogProps) {
  const [draft, setDraft] = useState<RoutineDraft>(() =>
    routine ? draftFromRoutine(routine) : EMPTY_ROUTINE,
  );
  const create = useCreateRoutine(companyId);
  const update = useUpdateRoutine(companyId);
  const patch = (change: Partial<RoutineDraft>) =>
    setDraft((current) => ({ ...current, ...change }));

  function submit() {
    const terms = {
      name: draft.name.trim(),
      schedule: buildSchedule(draft),
      workConfig: buildWorkConfig(draft),
    };
    if (routine) update.mutate({ routineId: routine.id, ...terms }, { onSuccess: onClose });
    else create.mutate({ companyId, enabled: true, ...terms }, { onSuccess: onClose });
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={routine ? 'Edit routine' : 'Create routine'}
      description="Opens the same ticket each time it comes due."
      submitLabel={routine ? 'Save Routine' : 'Create Routine'}
      pendingLabel="Saving…"
      pending={create.isPending || update.isPending}
      canSubmit={isRoutineDraftValid(draft)}
      onSubmit={submit}
      error={create.error ?? update.error}
    >
      <Field label="Name" htmlFor="routine-name">
        <Input
          id="routine-name"
          value={draft.name}
          onChange={(event) => patch({ name: event.target.value })}
          placeholder="Morning triage"
        />
      </Field>
      <RadioPads<RoutineTriggerKind>
        label="Runs"
        options={TRIGGERS}
        value={draft.triggerKind}
        onChange={(triggerKind) => patch({ triggerKind })}
      />
      <div className="grid grid-cols-2 gap-4">
        {draft.triggerKind === 'weekly' ? (
          <Field label="Day" htmlFor="routine-day">
            <NativeSelect
              id="routine-day"
              value={draft.dayOfWeek}
              onChange={(event) => patch({ dayOfWeek: event.target.value })}
            >
              {WEEKDAYS.map((day, index) => (
                <option key={day} value={index}>
                  {day}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
        {draft.triggerKind === 'interval' ? (
          <Field label="Minutes between runs" htmlFor="routine-interval">
            <Input
              id="routine-interval"
              type="number"
              min={1}
              value={draft.intervalMinutes}
              onChange={(event) => patch({ intervalMinutes: event.target.value })}
            />
          </Field>
        ) : (
          <Field label="Time" htmlFor="routine-time">
            <Input
              id="routine-time"
              type="time"
              value={draft.timeOfDay}
              onChange={(event) => patch({ timeOfDay: event.target.value })}
            />
          </Field>
        )}
      </div>
      <Field label="Ticket title" htmlFor="routine-ticket-title">
        <Input
          id="routine-ticket-title"
          value={draft.ticketTitle}
          onChange={(event) => patch({ ticketTitle: event.target.value })}
          placeholder="Triage new tickets"
        />
      </Field>
      <Field label="Ticket description" htmlFor="routine-ticket-description">
        <Textarea
          id="routine-ticket-description"
          value={draft.ticketDescription}
          onChange={(event) => patch({ ticketDescription: event.target.value })}
          placeholder="What to do, and what done looks like"
          rows={3}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Assignee" htmlFor="routine-assignee">
          <NativeSelect
            id="routine-assignee"
            value={draft.assigneeId}
            onChange={(event) => patch({ assigneeId: event.target.value })}
          >
            <option value="">Nobody</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}, {employee.title}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Priority" htmlFor="routine-priority">
          <NativeSelect
            id="routine-priority"
            value={draft.priority}
            onChange={(event) => patch({ priority: event.target.value as TicketPriority })}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority.value} value={priority.value}>
                {priority.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field label="Labels" htmlFor="routine-labels" hint="Separate with commas.">
        <Input
          id="routine-labels"
          value={draft.labels}
          onChange={(event) => patch({ labels: event.target.value })}
        />
      </Field>
    </FormDialog>
  );
}
