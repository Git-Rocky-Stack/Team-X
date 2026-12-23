import type {
  Employee,
  Goal,
  Project,
  ScheduleItemKind,
  Ticket,
  TicketPriority,
} from '@team-x/shared-types';
import { useState } from 'react';

import { SCHEDULE_KINDS } from './schedule-model.js';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useCreateScheduleItem } from '@/hooks/use-schedule.js';
import { fromDateInput, toDateInput } from '@/lib/date-input.js';
import { PRIORITIES } from '@/lib/work-labels.js';

type LinkKind = 'none' | 'ticket' | 'project' | 'goal';

interface Draft {
  title: string;
  description: string;
  kind: ScheduleItemKind;
  priority: TicketPriority;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  reminderDate: string;
  reminderTime: string;
  assigneeId: string;
  linkKind: LinkKind;
  linkId: string;
}

const emptyDraft = (): Draft => ({
  title: '',
  description: '',
  kind: 'task',
  priority: 'medium',
  startDate: toDateInput(Date.now()),
  startTime: '09:00',
  endDate: '',
  endTime: '',
  reminderDate: '',
  reminderTime: '',
  assigneeId: '',
  linkKind: 'none',
  linkId: '',
});

interface ScheduleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  employees: Employee[];
  tickets: Ticket[];
  projects: Project[];
  goals: Goal[];
}

export function ScheduleDialog({
  open,
  onOpenChange,
  companyId,
  employees,
  tickets,
  projects,
  goals,
}: ScheduleDialogProps) {
  const createItem = useCreateScheduleItem();
  const [draft, setDraft] = useState(emptyDraft);
  const patch = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));

  const startsAt = fromDateInput(draft.startDate, draft.startTime || undefined);
  const endsAt = fromDateInput(draft.endDate, draft.endTime || draft.startTime || undefined);
  const reminderAt = fromDateInput(
    draft.reminderDate,
    draft.reminderTime || draft.startTime || undefined,
  );
  const endsBeforeStart = startsAt !== null && endsAt !== null && endsAt < startsAt;
  const linkTargets = { none: [], ticket: tickets, project: projects, goal: goals }[draft.linkKind];
  const linkId = draft.linkId || undefined;

  function handleSubmit() {
    if (!companyId || startsAt === null) return;
    createItem.mutate(
      {
        companyId,
        title: draft.title.trim(),
        description: draft.description.trim() || undefined,
        kind: draft.kind,
        priority: draft.priority,
        startsAt,
        endsAt: endsAt ?? undefined,
        reminderAt: reminderAt ?? undefined,
        assigneeId: draft.assigneeId || undefined,
        ticketId: draft.linkKind === 'ticket' ? linkId : undefined,
        projectId: draft.linkKind === 'project' ? linkId : undefined,
        goalId: draft.linkKind === 'goal' ? linkId : undefined,
      },
      {
        onSuccess: () => {
          setDraft(emptyDraft());
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Schedule work"
      description="An assigned employee is woken at the start time."
      submitLabel="Schedule Work"
      pendingLabel="Scheduling…"
      pending={createItem.isPending}
      canSubmit={
        companyId !== null &&
        draft.title.trim().length > 0 &&
        startsAt !== null &&
        !endsBeforeStart &&
        (draft.linkKind === 'none' || draft.linkId !== '')
      }
      onSubmit={handleSubmit}
      error={createItem.error}
      className="max-w-[640px]"
    >
      <Field label="Title" htmlFor="schedule-title">
        <Input
          id="schedule-title"
          value={draft.title}
          onChange={(event) => patch({ title: event.target.value })}
          placeholder="What happens"
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Type" htmlFor="schedule-kind">
          <NativeSelect
            id="schedule-kind"
            value={draft.kind}
            onChange={(event) => patch({ kind: event.target.value as ScheduleItemKind })}
          >
            {SCHEDULE_KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Priority" htmlFor="schedule-priority">
          <NativeSelect
            id="schedule-priority"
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

        <Field label="Start date" htmlFor="schedule-start-date">
          <Input
            id="schedule-start-date"
            type="date"
            value={draft.startDate}
            onChange={(event) => patch({ startDate: event.target.value })}
          />
        </Field>
        <Field label="Start time" htmlFor="schedule-start-time">
          <Input
            id="schedule-start-time"
            type="time"
            value={draft.startTime}
            onChange={(event) => patch({ startTime: event.target.value })}
          />
        </Field>
      </div>

      {/* A time is asked for once its date is set. */}
      <div className="grid items-start grid-cols-2 gap-3">
        <div className="space-y-4">
          <Field
            label="End date"
            htmlFor="schedule-end-date"
            hint={
              endsBeforeStart ? (
                <span className="text-fault">Ends before it starts.</span>
              ) : undefined
            }
          >
            <Input
              id="schedule-end-date"
              type="date"
              min={draft.startDate || undefined}
              value={draft.endDate}
              onChange={(event) => patch({ endDate: event.target.value })}
            />
          </Field>
          {draft.endDate ? (
            <Field label="End time" htmlFor="schedule-end-time">
              <Input
                id="schedule-end-time"
                type="time"
                value={draft.endTime || draft.startTime}
                onChange={(event) => patch({ endTime: event.target.value })}
              />
            </Field>
          ) : null}
        </div>
        <div className="space-y-4">
          <Field label="Reminder date" htmlFor="schedule-reminder-date">
            <Input
              id="schedule-reminder-date"
              type="date"
              value={draft.reminderDate}
              onChange={(event) => patch({ reminderDate: event.target.value })}
            />
          </Field>
          {draft.reminderDate ? (
            <Field label="Reminder time" htmlFor="schedule-reminder-time">
              <Input
                id="schedule-reminder-time"
                type="time"
                value={draft.reminderTime || draft.startTime}
                onChange={(event) => patch({ reminderTime: event.target.value })}
              />
            </Field>
          ) : null}
        </div>
      </div>

      <Field label="Assignee" htmlFor="schedule-assignee">
        <NativeSelect
          id="schedule-assignee"
          value={draft.assigneeId}
          onChange={(event) => patch({ assigneeId: event.target.value })}
        >
          <option value="">Unassigned</option>
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name}, {employee.title}
            </option>
          ))}
        </NativeSelect>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Linked to" htmlFor="schedule-link-kind">
          <NativeSelect
            id="schedule-link-kind"
            value={draft.linkKind}
            onChange={(event) => patch({ linkKind: event.target.value as LinkKind, linkId: '' })}
          >
            <option value="none">Nothing</option>
            <option value="ticket">A ticket</option>
            <option value="project">A project</option>
            <option value="goal">A goal</option>
          </NativeSelect>
        </Field>
        {draft.linkKind === 'none' ? null : (
          <Field label={`Which ${draft.linkKind}`} htmlFor="schedule-link-id">
            <NativeSelect
              id="schedule-link-id"
              value={draft.linkId}
              disabled={linkTargets.length === 0}
              onChange={(event) => patch({ linkId: event.target.value })}
            >
              <option value="">{linkTargets.length === 0 ? 'None exist yet' : 'Choose one'}</option>
              {linkTargets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.title}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      <Field label="Description" htmlFor="schedule-description">
        <Textarea
          id="schedule-description"
          value={draft.description}
          onChange={(event) => patch({ description: event.target.value })}
          rows={3}
        />
      </Field>
    </FormDialog>
  );
}
