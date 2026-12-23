import type { BudgetPolicySummary } from '@team-x/shared-types';
import { useId } from 'react';

import { budgetScopeLabel } from './budget-scopes.js';
import { budgetAlert, budgetUsed } from './budget-status.js';

import { DetailBody, DetailFacts, DetailHeader, Lamp, Meter } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { Switch } from '@/components/ui/switch.js';
import { useDeleteBudgetPolicy, useUpdateBudgetPolicy } from '@/hooks/use-budgets.js';
import { uncappedNote } from '@/lib/cost.js';
import { formatUsd } from '@/lib/format.js';

interface BudgetDetailProps {
  policy: BudgetPolicySummary;
  name: string;
  onEdit: () => void;
  onClose: () => void;
}

export function BudgetDetail({ policy, name, onEdit, onClose }: BudgetDetailProps) {
  const switchId = useId();
  const update = useUpdateBudgetPolicy(policy.companyId);
  const remove = useDeleteBudgetPolicy(policy.companyId);
  const alert = budgetAlert(policy);
  const used = budgetUsed(policy);
  const uncapped = uncappedNote(policy.unpricedRunCount, policy.unpricedModels);

  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={name}
        onClose={onClose}
        meta={<Lamp label={alert.label} tone={alert.tone} />}
        actions={
          <>
            <Button size="xs" variant="outline" onClick={onEdit}>
              Edit
            </Button>
            <ConfirmButton
              label="Delete"
              confirmLabel="Delete budget"
              pendingLabel="Deleting…"
              pending={remove.isPending}
              onConfirm={() => remove.mutate(policy.id, { onSuccess: onClose })}
            />
          </>
        }
      />
      <DetailBody>
        <FormError error={remove.error} />
        <div className="flex items-center gap-3">
          <Meter className="flex-1" label="Budget used" value={used} />
          <span className="text-caption text-muted-foreground">{Math.round(used * 100)}% used</span>
        </div>
        {uncapped ? <p className="text-body-sm text-hold">{uncapped}</p> : null}
        <DetailFacts
          facts={[
            { label: 'Applies to', value: budgetScopeLabel(policy.scopeKind) },
            {
              label: 'Spent this month',
              value: `${formatUsd(policy.currentSpendUsd)}${policy.estimatedRunCount > 0 ? ', partly estimated' : ''}`,
            },
            { label: 'Left', value: formatUsd(policy.remainingUsd) },
            { label: 'Monthly cap', value: formatUsd(policy.hardCapUsd) },
            {
              label: 'Warns at',
              value: `${formatUsd(policy.warningSpendUsd)}, ${policy.warningThresholdPct}% of the cap`,
            },
            { label: 'Asks you above', value: formatUsd(policy.approvalSpendUsd, 'Never') },
            {
              label: 'When the cap is reached',
              value: policy.autoPause ? 'Pauses the whole company' : 'Stops work charged to it',
            },
          ]}
        />
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={switchId} className="text-body-sm">
              Enforce this budget
            </label>
            <Switch
              id={switchId}
              checked={policy.enabled}
              disabled={update.isPending}
              onCheckedChange={(enabled) => update.mutate({ policyId: policy.id, enabled })}
            />
          </div>
          <FormError error={update.error} />
        </div>
      </DetailBody>
    </div>
  );
}
