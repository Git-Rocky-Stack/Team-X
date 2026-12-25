import type { Employee } from '@team-x/shared-types';
import { useState } from 'react';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { RoleOptions } from '@/features/hire/role-options.js';
import { useRoles } from '@/hooks/use-roles.js';
import { employeeLevelLabel } from '@/lib/employee-labels.js';

interface PromoteDialogProps {
  employee: Employee | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Reports its own failure through `error`; never rejects. */
  onPromote: (employeeId: string, roleId: string) => Promise<void>;
  error?: string | null;
}

export function PromoteDialog({ employee, open, ...props }: PromoteDialogProps) {
  return employee && open ? <PromoteForm employee={employee} {...props} /> : null;
}

function PromoteForm({
  employee,
  onOpenChange,
  onPromote,
  error,
}: Omit<PromoteDialogProps, 'employee' | 'open'> & { employee: Employee }) {
  const { roles } = useRoles();
  const [roleId, setRoleId] = useState(employee.roleId);
  const [pending, setPending] = useState(false);
  const role = roles.find((option) => option.id === roleId);
  const unchanged = roleId === employee.roleId;

  async function submit() {
    setPending(true);
    try {
      await onPromote(employee.id, roleId);
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Promote employee"
      description={`Choose the role ${employee.name} holds next. Their title follows the role.`}
      submitLabel="Confirm promote"
      pendingLabel="Promoting…"
      pending={pending}
      canSubmit={role !== undefined && !unchanged}
      onSubmit={submit}
      error={error}
      className="max-w-md"
    >
      <div data-promote-dialog="">
        <Field
          label="New role"
          htmlFor="promote-role"
          hint={
            unchanged || !role
              ? `Now ${employee.title}. Choose a different role.`
              : `Moves from ${employee.title} to ${role.name}, listed under ${employeeLevelLabel(role.level)}.`
          }
        >
          <NativeSelect
            id="promote-role"
            value={roleId}
            onChange={(event) => setRoleId(event.target.value)}
            data-promote-role-select=""
          >
            {role ? null : <option value={roleId}>{employee.title}</option>}
            <RoleOptions roles={roles} />
          </NativeSelect>
        </Field>
      </div>
    </FormDialog>
  );
}
