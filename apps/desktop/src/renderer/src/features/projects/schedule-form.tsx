import type {
  Employee,
  Goal,
  Project,
  ScheduleItem,
  ScheduleItemKind,
  Ticket,
  TicketPriority,
  UpdateScheduleItemRequest,
} from '@team-x/shared-types';

import { SCHEDULE_KINDS } from './schedule-model.js';

import { EmployeeOptions } from '@/components/ui/employee-options.js';
import { Field } from '@/components/ui/field.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { Textarea } from '@/components/ui/textarea.js';
import { fromDateInput, toDateInput, toTimeInput } from '@/lib/date-input.js';
import { PRIORITIES } from '@/lib/work-labels.js';

type LinkKind = 'none' | 'ticket' | 'project' | 'goal';

export interface ScheduleDraft {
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

/** What an entry can be linked to, and given to. */
export interface ScheduleChoices {
  employees: Employee[];
  tickets: Ticket[];
  projects: Project[];
  goals: Goal[];
}

export const emptySchedule = (): ScheduleDraft => ({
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

export function scheduleDraft(item: ScheduleItem): ScheduleDraft {
  return {
    title: item.title,
    description: item.description,
    kind: item.kind,
    priority: item.priority,
    startDate: toDateInput(item.startsAt),
    startTime: toTimeInput(item.startsAt),
    endDate: toDateInput(item.endsAt),
    endTime: toTimeInput(item.endsAt),
    reminderDate: toDateInput(item.reminderAt),
    reminderTime: toTimeInput(item.reminderAt),
    assigneeId: item.assigneeId ?? '',
    ...linkOf(item),
  };
}

function linkOf(item: ScheduleItem): Pick<ScheduleDraft, 'linkKind' | 'linkId'> {
  if (item.ticketId) return { linkKind: 'ticket', linkId: item.ticketId };
  if (item.projectId) return { linkKind: 'project', linkId: item.projectId };
  if (item.goalId) return { linkKind: 'goal', linkId: item.goalId };
  return { linkKind: 'none', linkId: '' };
}

/**
 * What `schedule.create` and `schedule.update` both take, or null while the
 * draft is not finished. An empty choice is stored as none.
 */
export function scheduleFields(draft: ScheduleDraft) {
  const title = draft.title.trim();
  const { startsAt, endsAt, reminderAt } = draftTimes(draft);
  const linkMissing = draft.linkKind !== 'none' && draft.linkId === '';
  if (!title || startsAt === null || endsBeforeStart(draft) || linkMissing) return null;

  const linkedTo = (kind: LinkKind) => (draft.linkKind === kind ? draft.linkId : null);
  return {
    title,
    description: draft.description.trim(),
    kind: draft.kind,
    priority: draft.priority,
    startsAt,
    endsAt,
    reminderAt,
    assigneeId: draft.assigneeId || null,
    ticketId: linkedTo('ticket'),
    projectId: linkedTo('project'),
    goalId: linkedTo('goal'),
  };
}

/**
 * The fields an edit changed, or null when there is nothing to save. Both sides
 * go through the form, so what it cannot show, such as seconds, is no change.
 */
export function scheduleChanges(
  item: ScheduleItem,
  draft: ScheduleDraft,
): Omit<UpdateScheduleItemRequest, 'scheduleItemId'> | null {
  const after = scheduleFields(draft);
  if (!after) return null;
  const before: Partial<typeof after> = scheduleFields(scheduleDraft(item)) ?? {};
  const changes = Object.entries(after).filter(
    ([key, value]) => before[key as keyof typeof after] !== value,
  );
  return changes.length > 0 ? Object.fromEntries(changes) : null;
}

function draftTimes(draft: ScheduleDraft) {
  const { startTime } = draft;
  return {
    startsAt: fromDateInput(draft.startDate, startTime || undefined),
    endsAt: fromDateInput(draft.endDate, draft.endTime || startTime || undefined),
    reminderAt: fromDateInput(draft.reminderDate, draft.reminderTime || startTime || undefined),
  };
}

function endsBeforeStart(draft: ScheduleDraft): boolean {
  const { startsAt, endsAt } = draftTimes(draft);
  return startsAt !== null && endsAt !== null && endsAt < startsAt;
}

interface ScheduleFieldsProps extends ScheduleChoices {
  /** Keeps ids unique when the create dialog opens over an edit form. */
  idPrefix: 'schedule' | 'schedule-edit';
  draft: ScheduleDraft;
  onChange: (draft: ScheduleDraft) => void;
}

export function ScheduleFields({
  idPrefix,
  draft,
  onChange,
  employees,
  tickets,
  projects,
  goals,
}: ScheduleFieldsProps) {
  const patch = (change: Partial<ScheduleDraft>) => onChange({ ...draft, ...change });
  const targets = { none: [], ticket: tickets, project: projects, goal: goals }[draft.linkKind];

  return (
    <>
      <Field label="Title" htmlFor={`${idPrefix}-title`}>
        <Input
          id={`${idPrefix}-title`}
          value={draft.title}
          onChange={(event) => patch({ title: event.target.value })}
          placeholder="What happens"
        />
      </Field>

      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Field label="Type" htmlFor={`${idPrefix}-kind`}>
          <NativeSelect
            id={`${idPrefix}-kind`}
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
        <Field label="Priority" htmlFor={`${idPrefix}-priority`}>
          <NativeSelect
            id={`${idPrefix}-priority`}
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

        <Field label="Start date" htmlFor={`${idPrefix}-start-date`}>
          <Input
            id={`${idPrefix}-start-date`}
            type="date"
            value={draft.startDate}
            onChange={(event) => patch({ startDate: event.target.value })}
          />
        </Field>
        <Field label="Start time" htmlFor={`${idPrefix}-start-time`}>
          <Input
            id={`${idPrefix}-start-time`}
            type="time"
            value={draft.startTime}
            onChange={(event) => patch({ startTime: event.target.value })}
          />
        </Field>
      </div>

      {/* A time can be set once its date is. */}
      <div className="grid grid-cols-2 items-start gap-3">
        <Field
          label="End date"
          htmlFor={`${idPrefix}-end-date`}
          hint={
            endsBeforeStart(draft) ? (
              <span className="text-fault">Ends before it starts.</span>
            ) : undefined
          }
        >
          <Input
            id={`${idPrefix}-end-date`}
            type="date"
            min={draft.startDate || undefined}
            value={draft.endDate}
            onChange={(event) => patch({ endDate: event.target.value })}
          />
        </Field>
        <Field label="End time" htmlFor={`${idPrefix}-end-time`}>
          <Input
            id={`${idPrefix}-end-time`}
            type="time"
            disabled={!draft.endDate}
            value={draft.endDate ? draft.endTime || draft.startTime : ''}
            onChange={(event) => patch({ endTime: event.target.value })}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 items-start gap-3">
        <Field
          label="Reminder date"
          htmlFor={`${idPrefix}-reminder-date`}
          hint="It shows in your Queue at this time. The Queue shows reminders of the workspace that is open."
        >
          <Input
            id={`${idPrefix}-reminder-date`}
            type="date"
            value={draft.reminderDate}
            onChange={(event) => patch({ reminderDate: event.target.value })}
          />
        </Field>
        <Field label="Reminder time" htmlFor={`${idPrefix}-reminder-time`}>
          <Input
            id={`${idPrefix}-reminder-time`}
            type="time"
            disabled={!draft.reminderDate}
            value={draft.reminderDate ? draft.reminderTime || draft.startTime : ''}
            onChange={(event) => patch({ reminderTime: event.target.value })}
          />
        </Field>
      </div>

      <Field label="Assignee" htmlFor={`${idPrefix}-assignee`}>
        <NativeSelect
          id={`${idPrefix}-assignee`}
          value={draft.assigneeId}
          onChange={(event) => patch({ assigneeId: event.target.value })}
        >
          <option value="">Unassigned</option>
          <EmployeeOptions employees={employees} chosenId={draft.assigneeId} />
        </NativeSelect>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Linked to" htmlFor={`${idPrefix}-link-kind`}>
          <NativeSelect
            id={`${idPrefix}-link-kind`}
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
          <Field label={`Which ${draft.linkKind}`} htmlFor={`${idPrefix}-link-id`}>
            <NativeSelect
              id={`${idPrefix}-link-id`}
              value={draft.linkId}
              disabled={targets.length === 0}
              onChange={(event) => patch({ linkId: event.target.value })}
            >
              <option value="">{targets.length === 0 ? 'None exist yet' : 'Choose one'}</option>
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.title}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      <Field label="Description" htmlFor={`${idPrefix}-description`}>
        <Textarea
          id={`${idPrefix}-description`}
          value={draft.description}
          onChange={(event) => patch({ description: event.target.value })}
          rows={3}
        />
      </Field>
    </>
  );
}
