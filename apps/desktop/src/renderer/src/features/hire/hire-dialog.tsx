import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { Glass } from '@/components/console/index.js';
import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useEmployeeEventSync, useEmployees } from '@/hooks/use-employees.js';
import { useHireEmployee } from '@/hooks/use-hire.js';
import { type RoleOption, useRoles } from '@/hooks/use-roles.js';
import { groupByLevel } from '@/lib/employee-labels.js';
import { errorMessage } from '@/lib/errors.js';
import { ipc } from '@/lib/ipc.js';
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
  useEmployeeEventSync(companyId);
  const { data: employees = [] } = useEmployees(companyId);
  const queryClient = useQueryClient();
  const hire = useHireEmployee();

  const [role, setRole] = useState<RoleOption | null>(null);
  const [name, setName] = useState('');
  const [managerId, setManagerId] = useState('');
  /** Set once the employee exists, so trying again only repeats the reporting line. */
  const [hiredId, setHiredId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function chooseRole(next: RoleOption) {
    // The role's title stands in for a name until someone types one.
    if (name.length === 0 || name === role?.name) setName(next.name);
    setRole(next);
  }

  async function submit() {
    if (!role || !companyId) return;
    setPending(true);
    setError(null);
    let employeeId = hiredId;
    try {
      if (!employeeId) {
        employeeId = (await hire.mutateAsync({ companyId, roleId: role.id, name: name.trim() }))
          .employeeId;
        setHiredId(employeeId);
      }
      if (managerId) await ipc.employees.setManager({ employeeId, managerId });
      onOpenChange(false);
    } catch (cause) {
      const reason = errorMessage(cause, 'The employee was not hired.');
      setError(employeeId ? `${name.trim()} is hired, but has no manager yet. ${reason}` : reason);
    } finally {
      setPending(false);
      if (employeeId) {
        queryClient.invalidateQueries({ queryKey: ['employees', companyId] });
        queryClient.invalidateQueries({ queryKey: ['orgchart', companyId] });
      }
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Hire employee"
      description="Choose a role and give the person a name. They can take work right away."
      submitLabel={hiredId ? 'Set manager' : 'Confirm Hire'}
      pendingLabel={hiredId ? 'Setting manager…' : 'Hiring…'}
      pending={pending}
      canSubmit={role !== null && name.trim().length > 0}
      onSubmit={submit}
      error={error}
      className="max-w-2xl"
    >
      <RolePicker selected={role} onSelect={chooseRole} disabled={hiredId !== null} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Employee name" htmlFor="hire-name">
          <Input
            id="hire-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Iris Kovac"
            disabled={hiredId !== null}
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
  selected: RoleOption | null;
  onSelect: (role: RoleOption) => void;
  disabled: boolean;
}

/** Every role in the pack on one display, by seniority. */
function RolePicker({ selected, onSelect, disabled }: RolePickerProps) {
  const { roles } = useRoles();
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
        disabled={disabled}
        data-hire-role-search=""
      />
      <Glass className="h-64 overflow-y-auto pb-2" data-hire-role-list="">
        {groups.length === 0 ? (
          <p className="px-4 py-3 text-body-sm text-muted-foreground">
            No roles match that search.
          </p>
        ) : (
          groups.map((group) => (
            <fieldset key={group.label} aria-label={group.label} disabled={disabled}>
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
