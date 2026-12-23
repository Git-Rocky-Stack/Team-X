import type { RoleSummary } from '@team-x/shared-types';
import { useMemo, useState } from 'react';

import { Glass, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useEmployees } from '@/hooks/use-employees.js';
import { useHireEmployee } from '@/hooks/use-hire.js';
import { useRoles } from '@/hooks/use-roles.js';
import { groupByLevel } from '@/lib/employee-labels.js';
import { cn } from '@/lib/utils.js';

interface HireDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
}

export function HireDialog({ open, ...props }: HireDialogProps) {
  // Mounted per opening, so every hire starts from an empty form.
  return open ? <HireForm {...props} /> : null;
}

function HireForm({ onOpenChange, companyId }: Omit<HireDialogProps, 'open'>) {
  const { data: employees = [] } = useEmployees(companyId);
  const hire = useHireEmployee();

  const [role, setRole] = useState<RoleSummary | null>(null);
  const [name, setName] = useState('');
  const [managerId, setManagerId] = useState('');

  function chooseRole(next: RoleSummary) {
    // The role's title stands in for a name until someone types one.
    if (name.length === 0 || name === role?.name) setName(next.name);
    setRole(next);
  }

  function submit() {
    if (!role || !companyId) return;
    hire.mutate(
      { companyId, roleId: role.id, name: name.trim(), managerId: managerId || null },
      { onSuccess: () => onOpenChange(false) },
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Hire employee"
      description="Choose a role and give the person a name. They can take work right away."
      submitLabel="Confirm Hire"
      pendingLabel="Hiring…"
      pending={hire.isPending}
      canSubmit={role !== null && name.trim().length > 0}
      onSubmit={submit}
      error={hire.error}
      className="max-w-2xl"
    >
      <RolePicker selected={role} onSelect={chooseRole} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Employee name" htmlFor="hire-name">
          <Input
            id="hire-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Iris Kovac"
          />
        </Field>
        <Field label="Reports to (optional)" htmlFor="hire-manager">
          <NativeSelect
            id="hire-manager"
            value={managerId}
            onChange={(event) => setManagerId(event.target.value)}
            data-hire-manager-select=""
          >
            <option value="">No manager</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}, {employee.title}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
    </FormDialog>
  );
}

const ROLE_ROW = 'display-row cursor-pointer text-body-sm hover:bg-foreground/5';

interface RolePickerProps {
  selected: RoleSummary | null;
  onSelect: (role: RoleSummary) => void;
}

/** Every role in the pack on one display, by seniority. */
function RolePicker({ selected, onSelect }: RolePickerProps) {
  const { roles, isLoading, isError, refetch } = useRoles();
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return groupByLevel(
      roles.filter((role) => role.name.toLowerCase().includes(needle) || role.id.includes(needle)),
    );
  }, [roles, query]);

  return (
    <Field label="Role" htmlFor="hire-role-search">
      <Input
        id="hire-role-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search roles"
        aria-label="Search roles"
        data-hire-role-search=""
      />
      <Glass className="h-64 overflow-y-auto pb-2" data-hire-role-list="">
        {isLoading ? (
          <SubviewState state="loading" title="Loading roles" />
        ) : isError ? (
          <SubviewState
            state="error"
            title="The roles could not be loaded"
            action={
              <Button type="button" size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : groups.length === 0 ? (
          <p className="px-4 py-3 text-body-sm text-muted-foreground">
            No roles match that search.
          </p>
        ) : (
          groups.map((group) => (
            <fieldset key={group.label} aria-label={group.label}>
              <legend className="w-full px-4 pb-1 pt-3 text-silk text-muted-foreground">
                {group.label}
              </legend>
              <div className="grid grid-cols-2">
                {group.members.map((role) => (
                  <label
                    key={role.id}
                    className={cn(ROLE_ROW, role.id === selected?.id && 'display-row-active glow')}
                  >
                    <input
                      type="radio"
                      name="hire-role"
                      value={role.id}
                      checked={role.id === selected?.id}
                      onChange={() => onSelect(role)}
                      className="sr-only"
                      data-hire-role={role.id}
                    />
                    <span className="truncate">{role.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))
        )}
      </Glass>
    </Field>
  );
}
