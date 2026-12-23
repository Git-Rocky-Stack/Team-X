import { useState } from 'react';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useCreateGoal } from '@/hooks/use-goals.js';
import { fromDateInput } from '@/lib/date-input.js';

interface CreateGoalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
}

const EMPTY = { title: '', description: '', targetDate: '' };

export function CreateGoalDialog({ open, onOpenChange, companyId }: CreateGoalDialogProps) {
  const [draft, setDraft] = useState(EMPTY);
  const createGoal = useCreateGoal();
  const patch = (change: Partial<typeof EMPTY>) =>
    setDraft((current) => ({ ...current, ...change }));

  function handleSubmit() {
    if (!companyId) return;
    createGoal.mutate(
      {
        companyId,
        title: draft.title.trim(),
        description: draft.description.trim() || undefined,
        targetDate: fromDateInput(draft.targetDate) ?? undefined,
      },
      {
        onSuccess: () => {
          setDraft(EMPTY);
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create goal"
      description="Progress is the share of its projects that are completed."
      submitLabel="Create Goal"
      pendingLabel="Creating…"
      pending={createGoal.isPending}
      canSubmit={companyId !== null && draft.title.trim().length > 0}
      onSubmit={handleSubmit}
      error={createGoal.error}
    >
      <Field label="Title" htmlFor="goal-title">
        <Input
          id="goal-title"
          value={draft.title}
          onChange={(event) => patch({ title: event.target.value })}
          placeholder="What the company should achieve"
        />
      </Field>
      <Field label="Description" htmlFor="goal-desc">
        <Textarea
          id="goal-desc"
          value={draft.description}
          onChange={(event) => patch({ description: event.target.value })}
          placeholder="Context, and how you will know it is achieved"
          rows={4}
        />
      </Field>
      <Field label="Target date" htmlFor="goal-date">
        <Input
          id="goal-date"
          type="date"
          value={draft.targetDate}
          onChange={(event) => patch({ targetDate: event.target.value })}
        />
      </Field>
    </FormDialog>
  );
}
