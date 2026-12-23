import type { Employee } from '@team-x/shared-types';
import { type ReactNode, useCallback, useState } from 'react';

import { EmployeeProfileDialog, type EmployeeProfileSaveInput } from './employee-profile-dialog.js';
import { FireDialog } from './fire-dialog.js';
import { OrgChartTree } from './org-chart-tree.js';
import { PromoteDialog } from './promote-dialog.js';

import { Notice, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useFireEmployee } from '@/hooks/use-fire-employee.js';
import { useOrgChart, useOrgChartEventSync } from '@/hooks/use-org-chart.js';
import { usePromoteEmployee } from '@/hooks/use-promote-employee.js';
import { ROLE_OPTIONS } from '@/hooks/use-roles.js';
import { useSetManager } from '@/hooks/use-set-manager.js';
import { useUpdateEmployee } from '@/hooks/use-update-employee.js';
import { errorMessage } from '@/lib/errors.js';
import { useAppStore } from '@/store/app-store.js';

const DESCRIPTION = 'Select a person to act on them, or drag one onto a new manager.';

interface OrgChartViewProps {
  companyId: string | null;
}

export function OrgChartView({ companyId }: OrgChartViewProps) {
  useOrgChartEventSync(companyId);
  const { data: orgChart, isLoading, isError, refetch } = useOrgChart(companyId);
  const fireEmployee = useFireEmployee(companyId ?? '');
  const updateEmployee = useUpdateEmployee(companyId ?? '');
  const promoteEmployee = usePromoteEmployee(companyId ?? '');
  const setManager = useSetManager(companyId ?? '');
  const setSelectedEmployee = useAppStore((state) => state.setSelectedEmployee);
  const [notice, setNotice] = useState<{ message: string; failed?: boolean } | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const [profileTarget, setProfileTarget] = useState<Employee | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<Employee | null>(null);
  const [fireTarget, setFireTarget] = useState<Employee | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const [fireError, setFireError] = useState<string | null>(null);

  async function handleSetManager(employeeId: string, managerId: string | null) {
    try {
      setNotice(null);
      await setManager.mutateAsync({ employeeId, managerId });
      setNotice({ message: 'Reporting line updated.' });
    } catch (error) {
      setNotice({
        message: `Could not update reporting line. ${errorMessage(error)}`,
        failed: true,
      });
    }
  }

  async function handlePromote(employeeId: string, roleId: string) {
    const role = ROLE_OPTIONS.find((option) => option.id === roleId);
    try {
      setPromoteError(null);
      await promoteEmployee.mutateAsync({
        employeeId,
        newRoleId: roleId,
        optimisticLevel: role?.level,
        optimisticTitle: role?.name,
      });
      setPromoteTarget(null);
      setNotice({ message: 'Employee role updated.' });
    } catch (error) {
      setPromoteError(errorMessage(error));
    }
  }

  async function handleSaveProfile(input: EmployeeProfileSaveInput) {
    const current = orgChart?.employees.find((employee) => employee.id === input.employeeId);
    const currentManagerId =
      orgChart?.edges.find((edge) => edge.reportId === input.employeeId)?.managerId ?? null;
    const role = ROLE_OPTIONS.find((option) => option.id === input.roleId);

    try {
      setProfileError(null);
      setNotice(null);
      if (current && input.roleId !== current.roleId) {
        await promoteEmployee.mutateAsync({
          employeeId: input.employeeId,
          newRoleId: input.roleId,
          optimisticLevel: role?.level,
          optimisticTitle: role?.name,
        });
      }
      await updateEmployee.mutateAsync({
        employeeId: input.employeeId,
        name: input.name,
        title: input.title,
        modelPref: input.modelPref,
        providerPref: input.providerPref,
        avatar: input.avatar,
      });
      if (input.managerId !== currentManagerId) {
        await setManager.mutateAsync({
          employeeId: input.employeeId,
          managerId: input.managerId,
        });
      }
      setProfileTarget(null);
      setNotice({ message: 'Employee profile updated.' });
    } catch (error) {
      setProfileError(errorMessage(error));
    }
  }

  async function handleFire(employeeId: string) {
    try {
      setFireError(null);
      await fireEmployee.mutateAsync(employeeId);
      setFireTarget(null);
      setNotice({ message: 'Employee removed.' });
    } catch (error) {
      setFireError(errorMessage(error));
    }
  }

  function blockedState(): { state: string; body: ReactNode } | null {
    if (companyId === null) {
      return {
        state: 'no-company',
        body: (
          <ViewState
            state="empty"
            title="No workspace selected"
            description="Choose or create a workspace to see who reports to whom."
          />
        ),
      };
    }
    if (isLoading) {
      return {
        state: 'loading',
        body: <ViewState state="loading" title="Loading org chart" />,
      };
    }
    if (isError || !orgChart) {
      return {
        state: 'error',
        body: (
          <ViewState
            state="error"
            title="Org chart could not load"
            action={
              <Button
                variant="outline"
                size="xs"
                data-org-chart-retry=""
                onClick={() => void refetch()}
              >
                Retry
              </Button>
            }
          />
        ),
      };
    }
    if (orgChart.employees.length === 0) {
      return {
        state: 'empty',
        body: (
          <ViewState
            state="empty"
            title="No employees yet"
            description="Hire someone to start the org chart."
          />
        ),
      };
    }
    return null;
  }

  const blocked = blockedState();
  if (blocked || companyId === null || !orgChart) {
    return (
      <section
        className="rack"
        data-org-chart-view=""
        data-org-chart-state={blocked?.state ?? 'loading'}
      >
        <ViewHeader title="Org chart" description={DESCRIPTION} />
        {blocked?.body}
      </section>
    );
  }

  return (
    <section className="rack" data-org-chart-view="">
      <ViewHeader title="Org chart" description={DESCRIPTION} />

      <OrgChartTree
        employees={orgChart.employees}
        edges={orgChart.edges}
        rootIds={orgChart.rootIds}
        onChat={setSelectedEmployee}
        onProfile={(employee) => {
          setProfileError(null);
          setProfileTarget(employee);
        }}
        onPromote={(employee) => {
          setPromoteError(null);
          setPromoteTarget(employee);
        }}
        onFire={(employee) => {
          setFireError(null);
          setFireTarget(employee);
        }}
        onSetManager={handleSetManager}
      />

      {notice ? <Notice {...notice} onDismiss={dismissNotice} data-org-chart-toast="" /> : null}

      <EmployeeProfileDialog
        companyId={companyId}
        employee={profileTarget}
        employees={orgChart.employees}
        currentManagerId={
          profileTarget
            ? (orgChart.edges.find((edge) => edge.reportId === profileTarget.id)?.managerId ?? null)
            : null
        }
        open={profileTarget !== null}
        onOpenChange={(open) => {
          if (!open) setProfileTarget(null);
        }}
        onSave={handleSaveProfile}
        error={profileError}
      />
      <PromoteDialog
        employee={promoteTarget}
        open={promoteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPromoteTarget(null);
        }}
        onPromote={handlePromote}
        error={promoteError}
      />
      <FireDialog
        employee={fireTarget}
        open={fireTarget !== null}
        onOpenChange={(open) => {
          if (!open) setFireTarget(null);
        }}
        onFire={handleFire}
        error={fireError}
      />
    </section>
  );
}
