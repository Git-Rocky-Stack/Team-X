import type { BudgetScopeKind, Company } from '@team-x/shared-types';
import { useMemo } from 'react';

import { useEmployees } from '@/hooks/use-employees.js';
import { useRoutines } from '@/hooks/use-routines.js';
import { useRuntimeProfiles } from '@/hooks/use-runtime-profiles.js';

export interface BudgetTarget {
  id: string;
  name: string;
}

export type BudgetTargets = Record<BudgetScopeKind, readonly BudgetTarget[]>;

export const BUDGET_SCOPES: readonly { value: BudgetScopeKind; label: string }[] = [
  { value: 'company', label: 'Company' },
  { value: 'employee', label: 'Employee' },
  { value: 'runtime-profile', label: 'Runtime' },
  { value: 'routine', label: 'Routine' },
];

export function budgetScopeLabel(kind: BudgetScopeKind): string {
  return BUDGET_SCOPES.find((scope) => scope.value === kind)?.label ?? kind;
}

/** The name behind a budget's scope. Spend outlives what it was charged to, so a target can be gone. */
export function budgetTargetName(
  targets: BudgetTargets,
  kind: BudgetScopeKind,
  targetId: string,
): string {
  return (
    targets[kind].find((target) => target.id === targetId)?.name ??
    `Deleted ${budgetScopeLabel(kind).toLowerCase()}`
  );
}

/** Everything a budget can be set on, by name. */
export function useBudgetTargets(company: Company): BudgetTargets {
  const { data: employees } = useEmployees(company.id);
  const { data: runtimeProfiles } = useRuntimeProfiles(company.id);
  const { data: routines } = useRoutines(company.id);
  return useMemo(
    () => ({
      company: [{ id: company.id, name: company.name }],
      employee: employees ?? [],
      'runtime-profile': runtimeProfiles ?? [],
      routine: routines ?? [],
    }),
    [company.id, company.name, employees, runtimeProfiles, routines],
  );
}
