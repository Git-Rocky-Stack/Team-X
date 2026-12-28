import { useState } from 'react';

import {
  type ScheduleChoices,
  ScheduleFields,
  emptySchedule,
  scheduleFields,
} from './schedule-form.js';

import { FormDialog } from '@/components/ui/form-dialog.js';
import { useCreateScheduleItem } from '@/hooks/use-schedule.js';

interface ScheduleDialogProps extends ScheduleChoices {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
}

export function ScheduleDialog({ open, onOpenChange, companyId, ...choices }: ScheduleDialogProps) {
  const createItem = useCreateScheduleItem();
  const [draft, setDraft] = useState(emptySchedule);
  const fields = scheduleFields(draft);

  function handleSubmit() {
    if (!companyId || !fields) return;
    createItem.mutate(
      { companyId, ...fields },
      {
        onSuccess: () => {
          setDraft(emptySchedule());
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
      canSubmit={companyId !== null && fields !== null}
      onSubmit={handleSubmit}
      error={createItem.error}
      className="max-w-[640px]"
    >
      <ScheduleFields idPrefix="schedule" draft={draft} onChange={setDraft} {...choices} />
    </FormDialog>
  );
}
