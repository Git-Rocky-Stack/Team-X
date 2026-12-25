import type { BudgetPolicySummary } from '@team-x/shared-types';

import type { LampTone } from '@/components/console/index.js';

type BudgetState = Pick<BudgetPolicySummary, 'enabled' | 'alertLevel'>;

/** Where a budget stands. One that is switched off never warns, whatever has been spent. */
export function budgetAlert({ enabled, alertLevel }: BudgetState): {
  label: string;
  tone: LampTone;
} {
  if (!enabled) return { label: 'Off', tone: 'off' };
  switch (alertLevel) {
    case 'exceeded':
      return { label: 'Cap reached', tone: 'fault' };
    case 'approval-required':
      return { label: 'Needs approval', tone: 'hold' };
    case 'warning':
      return { label: 'Near the cap', tone: 'hold' };
    default:
      return { label: 'Within budget', tone: 'go' };
  }
}

/** Share of the cap spent, 0 to 1. Any spend against a cap of zero is all of it. */
export function budgetUsed({
  currentSpendUsd,
  hardCapUsd,
}: Pick<BudgetPolicySummary, 'currentSpendUsd' | 'hardCapUsd'>): number {
  const spent = Number(currentSpendUsd);
  const cap = Number(hardCapUsd);
  if (!(cap > 0)) return spent > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, spent / cap));
}
