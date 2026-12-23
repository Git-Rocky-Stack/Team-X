import type { Employee } from '@team-x/shared-types';
import { useState } from 'react';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useCreateTicket } from '@/hooks/use-tickets.js';
import { fromDateInput } from '@/lib/date-input.js';
import { PRIORITIES } from '@/lib/work-labels.js';

interface CreateTicketDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  employees: Employee[];
}

const EMPTY = { title: '', description: '', priority: 'medium', assigneeId: '', dueDate: '' };

export function CreateTicketDialog({
  open,
  onOpenChange,
  companyId,
  employees,
}: CreateTicketDialogProps) {
  const createTicket = useCreateTicket();
  const [draft, setDraft] = useState(EMPTY);
  const patch = (change: Partial<typeof EMPTY>) =>
    setDraft((current) => ({ ...current, ...change }));

  function handleSubmit() {
    if (!companyId) return;
    createTicket.mutate(
      {
        companyId,
        title: draft.title.trim(),
        description: draft.description.trim() || undefined,
        priority: draft.priority,
        assigneeId: draft.assigneeId || undefined,
        dueAt: fromDateInput(draft.dueDate) ?? undefined,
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
      title="Create ticket"
      description="An assigned employee starts work as soon as the ticket is filed."
      submitLabel="Create Ticket"
      pendingLabel="Creating…"
      pending={createTicket.isPending}
      canSubmit={companyId !== null && draft.title.trim().length > 0}
      onSubmit={handleSubmit}
      error={createTicket.error}
    >
      <Field label="Title" htmlFor="ticket-title">
        <Input
          id="ticket-title"
          value={draft.title}
          onChange={(e) => patch({ title: e.target.value })}
          placeholder="What needs to be done"
        />
      </Field>
      <Field label="Description" htmlFor="ticket-desc">
        <Textarea
          id="ticket-desc"
          value={draft.description}
          onChange={(e) => patch({ description: e.target.value })}
          placeholder="Context, requirements, and what finished looks like"
          rows={4}
        />
      </Field>
      <Field label="Assignee" htmlFor="ticket-assignee">
        <NativeSelect
          id="ticket-assignee"
          value={draft.assigneeId}
          onChange={(e) => patch({ assigneeId: e.target.value })}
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
        <Field label="Priority" htmlFor="ticket-priority">
          <NativeSelect
            id="ticket-priority"
            value={draft.priority}
            onChange={(e) => patch({ priority: e.target.value })}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority.value} value={priority.value}>
                {priority.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Due date" htmlFor="ticket-due-date">
          <Input
            id="ticket-due-date"
            type="date"
            value={draft.dueDate}
            onChange={(e) => patch({ dueDate: e.target.value })}
          />
        </Field>
      </div>
    </FormDialog>
  );
}
