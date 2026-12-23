import type { Employee, ScheduleItem } from '@team-x/shared-types';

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
import { useCompleteScheduleItem, useDeleteScheduleItem } from '@/hooks/use-schedule.js';
import { formatDate, formatDateTime } from '@/lib/format.js';
import { PRIORITIES, isRaisedPriority, workLabel } from '@/lib/work-labels.js';

function statusLamp(item: ScheduleItem): { label: string; tone: LampTone } {
  if (item.status === 'completed') return { label: 'Done', tone: 'go' };
  if (isOverdue(item, Date.now())) return { label: 'Overdue', tone: 'fault' };
  return { label: 'Scheduled', tone: 'live' };
}

interface ScheduleItemPanelProps {
  item: ScheduleItem;
  employees: Employee[];
  /** The ticket, project or goal this entry is about. */
  linked: { kind: string; title: string; open: () => void } | null;
  onClose: () => void;
}

/** One schedule entry. Entries derived from a due date are changed on the work itself. */
export function ScheduleItemPanel({ item, employees, linked, onClose }: ScheduleItemPanelProps) {
  const complete = useCompleteScheduleItem();
  const remove = useDeleteScheduleItem();
  const manual = item.sourceKind === 'manual';
  const priority = workLabel(PRIORITIES, item.priority);
  const assignee = employees.find((employee) => employee.id === item.assigneeId);

  const facts: DetailFact[] = [
    isWholeDay(item)
      ? { label: 'Date', value: formatDate(item.startsAt) }
      : { label: 'Starts', value: formatDateTime(item.startsAt) },
    ...(item.endsAt ? [{ label: 'Ends', value: formatDateTime(item.endsAt) }] : []),
    ...(item.reminderAt ? [{ label: 'Reminder', value: formatDateTime(item.reminderAt) }] : []),
    { label: 'Assignee', value: assignee?.name ?? 'Unassigned' },
    { label: 'Priority', value: priority.label },
    ...(linked ? [{ label: `Linked ${linked.kind}`, value: linked.title }] : []),
  ];

  return (
    <div className="flex h-full flex-col" data-schedule-detail={item.id}>
      <DetailHeader
        title={item.title}
        onClose={onClose}
        meta={
          <>
            <Lamp {...statusLamp(item)} />
            {isRaisedPriority(item.priority) ? <Lamp {...priority} /> : null}
            <span>{entryLabel(item)}</span>
          </>
        }
        actions={
          manual ? (
            <ConfirmButton
              label="Delete"
              confirmLabel="Delete entry"
              pendingLabel="Deleting…"
              pending={remove.isPending}
              onConfirm={() => remove.mutate(item.id, { onSuccess: onClose })}
            />
          ) : undefined
        }
      />
      <DetailBody>
        <FormError error={complete.error ?? remove.error} />
        {item.description ? <RichText className="text-body">{item.description}</RichText> : null}
        <DetailFacts facts={facts} />
        <div className="flex flex-wrap items-center gap-2">
          {manual && item.status === 'scheduled' ? (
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
      </DetailBody>
    </div>
  );
}
