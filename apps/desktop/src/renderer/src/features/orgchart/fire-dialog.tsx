import type { Employee } from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';

interface FireDialogProps {
  employee: Employee | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Reports its own failure through `error`; never rejects. */
  onFire: (employeeId: string) => Promise<void>;
  error?: string | null;
}

export function FireDialog({ employee, open, ...props }: FireDialogProps) {
  return employee && open ? <FireForm employee={employee} {...props} /> : null;
}

function FireForm({
  employee,
  onOpenChange,
  onFire,
  error,
}: Omit<FireDialogProps, 'employee' | 'open'> & { employee: Employee }) {
  const [confirmName, setConfirmName] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (confirmName !== employee.name || pending) return;
    setPending(true);
    try {
      await onFire(employee.id);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent showClose={false} className="max-w-md" data-fire-dialog="">
        <DialogHeader className="pr-0">
          <DialogTitle>Fire employee</DialogTitle>
          <DialogDescription>
            {employee.name} leaves the staff list. Their open tickets, projects and planned work
            become unassigned. Their reports move up to their manager, or to the top of the chart if
            there is none. Past work keeps their name.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field
            label="Type the employee name to confirm"
            htmlFor="fire-confirm-name"
            hint={`Exactly: ${employee.name}`}
          >
            <Input
              id="fire-confirm-name"
              value={confirmName}
              onChange={(event) => setConfirmName(event.target.value)}
              autoComplete="off"
              data-fire-confirm-name=""
            />
          </Field>
          <FormError error={error} />
          <DialogFooter>
            <Button variant="outline" size="sm" type="button" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              type="submit"
              disabled={confirmName !== employee.name || pending}
            >
              {pending ? 'Firing…' : 'Confirm fire'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
