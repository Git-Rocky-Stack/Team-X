import type { ScheduleItem } from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import {
  type ScheduleChoices,
  type ScheduleDraft,
  ScheduleFields,
  scheduleChanges,
  scheduleDraft,
} from './schedule-form.js';
import { entryLabel, isOverdue, isWholeDay } from './schedule-model.js';

import {
  DetailBody,
  type DetailFact,
  DetailFacts,
  DetailHeader,
  Lamp,
  type LampTone,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { RichText } from '@/components/ui/rich-text.js';
import {
  useCompleteScheduleItem,
  useDeleteScheduleItem,
  useUpdateScheduleItem,
} from '@/hooks/use-schedule.js';
import { formatDate, formatDateTime } from '@/lib/format.js';
import { PRIORITIES, isRaisedPriority, workLabel } from '@/lib/work-labels.js';

function statusLamp(item: ScheduleItem): { label: string; tone: LampTone } {
  if (item.status === 'completed') return { label: 'Done', tone: 'go' };
  if (isOverdue(item, Date.now())) return { label: 'Overdue', tone: 'fault' };
  return { label: 'Scheduled', tone: 'live' };
}

interface ScheduleItemPanelProps {
  item: ScheduleItem;
  choices: ScheduleChoices;
  /** The ticket, project or goal this entry is about. */
  linked: { kind: string; title: string; open: () => void } | null;
  onClose: () => void;
}

/** One schedule entry. Entries derived from a due date are changed on the work itself. */
export function ScheduleItemPanel({ item, choices, linked, onClose }: ScheduleItemPanelProps) {
  const remove = useDeleteScheduleItem();
  const [draft, setDraft] = useState<ScheduleDraft | null>(null);
  const manual = item.sourceKind === 'manual';

  return (
    <div className="flex h-full flex-col" data-schedule-detail={item.id}>
      <DetailHeader
        title={item.title}
        onClose={onClose}
        meta={
          <>
            <Lamp {...statusLamp(item)} />
            {isRaisedPriority(item.priority) ? (
              <Lamp {...workLabel(PRIORITIES, item.priority)} />
            ) : null}
            <span>{entryLabel(item)}</span>
          </>
        }
        actions={
          manual && !draft ? (
            <>
              {item.status === 'scheduled' ? (
                <Button size="xs" variant="outline" onClick={() => setDraft(scheduleDraft(item))}>
                  Edit
                </Button>
              ) : null}
              <ConfirmButton
                label="Delete"
                confirmLabel="Delete entry"
                pendingLabel="Deleting…"
                pending={remove.isPending}
                onConfirm={() => remove.mutate(item.id, { onSuccess: onClose })}
              />
            </>
          ) : undefined
        }
      />
      <DetailBody>
        <FormError error={remove.error} />
        {draft ? (
          <ScheduleEditForm
            item={item}
            draft={draft}
            onChange={setDraft}
            onDone={() => setDraft(null)}
            choices={choices}
          />
        ) : (
          <ScheduleOverview item={item} choices={choices} linked={linked} onClose={onClose} />
        )}
      </DetailBody>
    </div>
  );
}

interface ScheduleEditFormProps {
  item: ScheduleItem;
  draft: ScheduleDraft;
  onChange: (draft: ScheduleDraft) => void;
  onDone: () => void;
  choices: ScheduleChoices;
}

function ScheduleEditForm({ item, draft, onChange, onDone, choices }: ScheduleEditFormProps) {
  const update = useUpdateScheduleItem();
  const changes = scheduleChanges(item, draft);

  function handleSave(event: FormEvent) {
    event.preventDefault();
    if (changes) update.mutate({ scheduleItemId: item.id, ...changes }, { onSuccess: onDone });
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <ScheduleFields idPrefix="schedule-edit" draft={draft} onChange={onChange} {...choices} />
      <FormError error={update.error} />
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!changes || update.isPending}>
          {update.isPending ? 'Saving…' : 'Save Entry'}
        </Button>
      </div>
    </form>
  );
}

function ScheduleOverview({ item, choices, linked, onClose }: ScheduleItemPanelProps) {
  const complete = useCompleteScheduleItem();
  const assignee = choices.employees.find((employee) => employee.id === item.assigneeId);

  const facts: DetailFact[] = [
    isWholeDay(item)
      ? { label: 'Date', value: formatDate(item.startsAt) }
      : { label: 'Starts', value: formatDateTime(item.startsAt) },
    ...(item.endsAt ? [{ label: 'Ends', value: formatDateTime(item.endsAt) }] : []),
    ...(item.reminderAt ? [{ label: 'Reminder', value: formatDateTime(item.reminderAt) }] : []),
    { label: 'Assignee', value: assignee?.name ?? 'Unassigned' },
    { label: 'Priority', value: workLabel(PRIORITIES, item.priority).label },
    ...(linked ? [{ label: `Linked ${linked.kind}`, value: linked.title }] : []),
  ];

  return (
    <>
      <FormError error={complete.error} />
      {item.description ? <RichText className="text-body">{item.description}</RichText> : null}
      <DetailFacts facts={facts} />
      <div className="flex flex-wrap items-center gap-2">
        {item.sourceKind === 'manual' && item.status === 'scheduled' ? (
          <Button
            size="sm"
            disabled={complete.isPending}
            onClick={() => complete.mutate(item.id, { onSuccess: onClose })}
          >
            {complete.isPending ? 'Saving…' : 'Mark as Done'}
          </Button>
        ) : null}
        {linked ? (
          <Button size="sm" variant="outline" onClick={linked.open}>
            Open {linked.kind}
          </Button>
        ) : null}
      </div>
    </>
  );
}
