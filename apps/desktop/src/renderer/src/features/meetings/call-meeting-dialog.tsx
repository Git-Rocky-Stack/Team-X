import type { Employee } from '@team-x/shared-types';
import { useState } from 'react';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useCallMeeting } from '@/hooks/use-meetings.js';
import { plural } from '@/lib/format.js';

interface CallMeetingDialogProps {
  companyId: string;
  employees: Employee[];
  open: boolean;
  onClose: () => void;
  onCreated: (meetingId: string) => void;
}

const NOBODY: ReadonlySet<string> = new Set();

export function CallMeetingDialog({
  companyId,
  employees,
  open,
  onClose,
  onCreated,
}: CallMeetingDialogProps) {
  const [agenda, setAgenda] = useState('');
  const [chosenChairId, setChairId] = useState('');
  const [selectedIds, setSelectedIds] = useState(NOBODY);
  const callMeeting = useCallMeeting();

  // The roster loads after this mounts, so the default chair is resolved on use, not stored.
  const chairId = employees.some((employee) => employee.id === chosenChairId)
    ? chosenChairId
    : (employees[0]?.id ?? '');
  // The chair always attends, whether or not their box was ticked.
  const attendeeIds = [chairId, ...[...selectedIds].filter((id) => id !== chairId)];

  function toggleAttendee(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function handleSubmit() {
    callMeeting.mutate(
      { companyId, chairId, attendeeIds, agenda: agenda.trim() },
      {
        onSuccess: ({ meetingId }) => {
          onCreated(meetingId);
          setAgenda('');
          setSelectedIds(NOBODY);
          onClose();
        },
      },
    );
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Call meeting"
      description="Everyone you pick talks the agenda through until you end it."
      submitLabel="Start Meeting"
      pendingLabel="Starting…"
      pending={callMeeting.isPending}
      canSubmit={chairId !== '' && selectedIds.size > 0}
      onSubmit={handleSubmit}
      error={callMeeting.error}
    >
      <Field label="Agenda" htmlFor="meeting-agenda">
        <Textarea
          id="meeting-agenda"
          value={agenda}
          onChange={(event) => setAgenda(event.target.value)}
          placeholder="What should be decided"
          rows={3}
        />
      </Field>
      <Field label="Chair" htmlFor="meeting-chair">
        <NativeSelect
          id="meeting-chair"
          value={chairId}
          onChange={(event) => setChairId(event.target.value)}
        >
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name}, {employee.title}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <fieldset className="min-w-0 space-y-1">
        <legend className="mb-1 text-silk text-muted-foreground">
          Attendees
          {selectedIds.size > 0 ? `, ${plural(attendeeIds.length, 'person', 'people')}` : ''}
        </legend>
        <div className="glass max-h-52 divide-y divide-hairline overflow-y-auto">
          {employees.map((employee) => (
            <label key={employee.id} className="display-row cursor-pointer">
              <input
                type="checkbox"
                checked={selectedIds.has(employee.id)}
                onChange={() => toggleAttendee(employee.id)}
              />
              <span className="min-w-0 flex-1 truncate text-body-sm">{employee.name}</span>
              <span className="truncate text-caption text-muted-foreground">{employee.title}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </FormDialog>
  );
}
