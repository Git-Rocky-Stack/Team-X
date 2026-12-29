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
import { NativeSelect } from '@/components/ui/native-select.js';
import { RoleOptions } from '@/features/hire/role-options.js';
import { useProviderOptions } from '@/features/settings/use-provider-options.js';
import { useRoles } from '@/hooks/use-roles.js';
import { useBindEmployeeRuntimeProfile, useRuntimeProfiles } from '@/hooks/use-runtime-profiles.js';
import { employeeLevelLabel } from '@/lib/employee-labels.js';

export interface EmployeeProfileSaveInput {
  employeeId: string;
  name: string;
  title: string;
  roleId: string;
  managerId: string | null;
  modelPref: string | null;
  providerPref: string | null;
  avatar: string | null;
}

interface EmployeeProfileDialogProps {
  companyId: string | null;
  employee: Employee | null;
  employees: Employee[];
  currentManagerId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Reports its own failure through `error`; never rejects. */
  onSave: (input: EmployeeProfileSaveInput) => Promise<void>;
  error?: string | null;
}

export function EmployeeProfileDialog({ employee, open, ...props }: EmployeeProfileDialogProps) {
  return employee && open ? <ProfileForm employee={employee} {...props} /> : null;
}

const textOrNull = (value: string) => value.trim() || null;

const WORKSPACE_DEFAULT = { value: '', label: 'Workspace default' };

function ProfileForm({
  companyId,
  employee,
  employees,
  currentManagerId,
  onOpenChange,
  onSave,
  error,
}: Omit<EmployeeProfileDialogProps, 'employee' | 'open'> & { employee: Employee }) {
  const { roles } = useRoles();
  const { data: runtimeProfiles = [] } = useRuntimeProfiles(companyId);
  const bindRuntime = useBindEmployeeRuntimeProfile(companyId);

  const [name, setName] = useState(employee.name);
  const [title, setTitle] = useState(employee.title);
  const [roleId, setRoleId] = useState(employee.roleId);
  const [managerId, setManagerId] = useState(currentManagerId ?? '');
  const [modelPref, setModelPref] = useState(employee.modelPref ?? '');
  const [providerPref, setProviderPref] = useState(employee.providerPref ?? '');
  const providerOptions = useProviderOptions(employee.providerPref ?? '', WORKSPACE_DEFAULT);
  const [avatar, setAvatar] = useState(employee.avatar ?? '');
  /** Undefined until someone changes it: the current binding arrives after the dialog opens. */
  const [chosenRuntimeId, setChosenRuntimeId] = useState<string>();
  const [pending, setPending] = useState(false);

  const role = roles.find((option) => option.id === roleId);
  const boundRuntimeId =
    runtimeProfiles.find((profile) => profile.boundEmployeeIds.includes(employee.id))?.id ?? '';
  const runtimeId = chosenRuntimeId ?? boundRuntimeId;
  const canSubmit = name.trim().length > 0 && title.trim().length > 0 && roleId.length > 0;

  function changeRole(nextRoleId: string) {
    setRoleId(nextRoleId);
    const nextRole = roles.find((option) => option.id === nextRoleId);
    // Follow the role until someone writes a title of their own.
    if (nextRole && [employee.title, role?.name].includes(title.trim())) setTitle(nextRole.name);
  }

  function changeProvider(next: string) {
    setProviderPref(next);
    // The name of a model means nothing to another provider.
    setModelPref(next === (employee.providerPref ?? '') ? (employee.modelPref ?? '') : '');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || pending) return;
    setPending(true);
    try {
      if (companyId && runtimeId !== boundRuntimeId) {
        await bindRuntime.mutateAsync({
          companyId,
          employeeId: employee.id,
          runtimeProfileId: runtimeId || null,
        });
      }
      await onSave({
        employeeId: employee.id,
        name: name.trim(),
        title: title.trim(),
        roleId,
        managerId: managerId || null,
        modelPref: textOrNull(modelPref),
        providerPref: textOrNull(providerPref),
        avatar: textOrNull(avatar),
      });
    } catch {
      // Only the runtime binding rejects, and its error is shown below. Nothing else was saved.
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        showClose={false}
        className="max-h-[88vh] max-w-2xl grid-rows-[auto_minmax(0,1fr)]"
        data-employee-profile-dialog=""
      >
        <DialogHeader className="pr-0">
          <DialogTitle>Employee profile</DialogTitle>
          <DialogDescription>
            Who {employee.name} is, whom they report to, and what they run on.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-col gap-4">
          <div className="-mx-1 grid min-h-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto p-1">
            <Field label="Name" htmlFor="profile-name">
              <Input
                id="profile-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
                data-employee-profile-name=""
              />
            </Field>
            <Field label="Title" htmlFor="profile-title">
              <Input
                id="profile-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={160}
                data-employee-profile-title=""
              />
            </Field>
            <Field
              label="Role"
              htmlFor="profile-role"
              hint={role ? `Listed under ${employeeLevelLabel(role.level)}.` : undefined}
            >
              <NativeSelect
                id="profile-role"
                value={roleId}
                onChange={(event) => changeRole(event.target.value)}
                data-employee-profile-role=""
              >
                {role ? null : <option value={roleId}>{employee.title}</option>}
                <RoleOptions roles={roles} />
              </NativeSelect>
            </Field>
            <Field label="Reports to" htmlFor="profile-manager">
              <NativeSelect
                id="profile-manager"
                value={managerId}
                onChange={(event) => setManagerId(event.target.value)}
                data-employee-profile-manager=""
              >
                <option value="">No manager</option>
                {employees
                  .filter((manager) => manager.id !== employee.id)
                  .map((manager) => (
                    <option key={manager.id} value={manager.id}>
                      {manager.name}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field
              label="Provider"
              htmlFor="profile-provider"
              hint="If it cannot be used, the work stops and says why."
            >
              <NativeSelect
                id="profile-provider"
                value={providerPref}
                onChange={(event) => changeProvider(event.target.value)}
                data-employee-profile-provider=""
              >
                {providerOptions.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Model" htmlFor="profile-model" hint="Empty follows the provider default.">
              <Input
                id="profile-model"
                value={modelPref}
                onChange={(event) => setModelPref(event.target.value)}
                maxLength={120}
                placeholder="Default"
                data-employee-profile-model=""
              />
            </Field>
            <Field label="Runtime profile" htmlFor="profile-runtime">
              <NativeSelect
                id="profile-runtime"
                value={runtimeId}
                onChange={(event) => setChosenRuntimeId(event.target.value)}
                data-employee-profile-runtime=""
              >
                <option value="">None</option>
                {runtimeProfiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {`${profile.name}, ${profile.kind}${profile.enabled ? '' : ' (off)'}`}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Avatar address" htmlFor="profile-avatar">
              <Input
                id="profile-avatar"
                value={avatar}
                onChange={(event) => setAvatar(event.target.value)}
                maxLength={500}
                placeholder="Optional"
                data-employee-profile-avatar=""
              />
            </Field>
          </div>
          <FormError error={bindRuntime.error ?? error} />
          <DialogFooter>
            <Button variant="outline" size="sm" type="button" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              type="submit"
              disabled={!canSubmit || pending}
              data-employee-profile-save=""
            >
              {pending ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
