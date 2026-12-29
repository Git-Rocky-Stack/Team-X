import type { Employee, RuntimeProfileSummary } from '@team-x/shared-types';

import { LoadError } from './load-error.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { FormError } from '@/components/ui/form-error.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useEmployees } from '@/hooks/use-employees.js';
import { useBindEmployeeRuntimeProfile, useRuntimeProfiles } from '@/hooks/use-runtime-profiles.js';

function BindingRow({
  employee,
  profiles,
}: { employee: Employee; profiles: readonly RuntimeProfileSummary[] }) {
  // One mutation per row, so a failure shows beside the employee it concerns.
  const bind = useBindEmployeeRuntimeProfile(employee.companyId);
  const bound = profiles.find((profile) => profile.boundEmployeeIds.includes(employee.id));
  const selectId = `runtime-binding-${employee.id}`;
  return (
    <div className="display-row" data-runtime-employee-binding={employee.id}>
      <label htmlFor={selectId} className="min-w-0 flex-1">
        <span className="block truncate text-body-sm">{employee.name}</span>
        <span className="block truncate text-caption text-muted-foreground">{employee.title}</span>
      </label>
      <FormError error={bind.error} />
      <NativeSelect
        id={selectId}
        className="h-8 w-72 shrink-0"
        value={bound?.id ?? ''}
        disabled={bind.isPending}
        onChange={(event) =>
          bind.mutate({
            companyId: employee.companyId,
            employeeId: employee.id,
            runtimeProfileId: event.target.value || null,
          })
        }
      >
        <option value="">Workspace default</option>
        {profiles.map((profile) => (
          <option key={profile.id} value={profile.id}>
            {profile.enabled ? profile.name : `${profile.name} (off)`}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** Which runtime each employee's work goes to. */
export function RuntimeBindingsPanel({ companyId }: { companyId: string }) {
  const employees = useEmployees(companyId);
  const profiles = useRuntimeProfiles(companyId);

  function body() {
    if (employees.isLoading || profiles.isLoading) {
      return <SubviewState state="loading" title="Loading assignments" />;
    }
    if (!employees.data || !profiles.data) {
      return (
        <LoadError
          inPlate
          title="Assignments could not be loaded"
          error={employees.error ?? profiles.error}
          onRetry={() => {
            void employees.refetch();
            void profiles.refetch();
          }}
        />
      );
    }
    if (employees.data.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="No employees yet"
          description="Hire someone, then choose where their work runs."
        />
      );
    }
    return (
      <div className="glass divide-y divide-hairline">
        {employees.data.map((employee) => (
          <BindingRow key={employee.id} employee={employee} profiles={profiles.data} />
        ))}
      </div>
    );
  }

  return <Plate title="Assignments">{body()}</Plate>;
}
