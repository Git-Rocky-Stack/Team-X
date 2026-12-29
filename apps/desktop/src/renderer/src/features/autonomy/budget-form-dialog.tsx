import type { BudgetPolicy, Company } from '@team-x/shared-types';
import { useState } from 'react';

import {
  type BudgetDraft,
  budgetTerms,
  draftFromPolicy,
  emptyBudgetDraft,
  isBudgetDraftValid,
} from './budget-draft.js';
import {
  BUDGET_SCOPES,
  type BudgetTargets,
  budgetScopeLabel,
  budgetTargetName,
} from './budget-scopes.js';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useCreateBudgetPolicy, useUpdateBudgetPolicy } from '@/hooks/use-budgets.js';

interface BudgetFormDialogProps {
  /** The budget to change, or null to create one. Mount the dialog per edit: it reads this once. */
  policy: BudgetPolicy | null;
  company: Company;
  targets: BudgetTargets;
  onClose: () => void;
}

export function BudgetFormDialog({ policy, company, targets, onClose }: BudgetFormDialogProps) {
  const [draft, setDraft] = useState<BudgetDraft>(() =>
    policy ? draftFromPolicy(policy) : emptyBudgetDraft(company.id),
  );
  const create = useCreateBudgetPolicy(company.id);
  const update = useUpdateBudgetPolicy(company.id);
  const patch = (change: Partial<BudgetDraft>) =>
    setDraft((current) => ({ ...current, ...change }));

  function submit() {
    if (policy) {
      update.mutate({ policyId: policy.id, ...budgetTerms(draft) }, { onSuccess: onClose });
      return;
    }
    create.mutate(
      {
        companyId: company.id,
        scopeKind: draft.scopeKind,
        scopeRefId: draft.targetId,
        ...budgetTerms(draft),
      },
      { onSuccess: onClose },
    );
  }

  const options = targets[draft.scopeKind];

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={policy ? 'Edit budget' : 'Create budget'}
      description={
        policy
          ? `Monthly limit for ${budgetTargetName(targets, policy.scopeKind, policy.scopeRefId)}.`
          : 'Work charged to it stops once the monthly cap is spent. Work without a known price is not counted, so it cannot reach the cap.'
      }
      submitLabel={policy ? 'Save Budget' : 'Create Budget'}
      pendingLabel="Saving…"
      pending={create.isPending || update.isPending}
      canSubmit={isBudgetDraftValid(draft)}
      onSubmit={submit}
      error={create.error ?? update.error}
    >
      {policy ? null : (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Applies to" htmlFor="budget-scope">
            <NativeSelect
              id="budget-scope"
              value={draft.scopeKind}
              onChange={(event) => {
                const scope = BUDGET_SCOPES.find(({ value }) => value === event.target.value);
                if (scope) {
                  patch({ scopeKind: scope.value, targetId: targets[scope.value][0]?.id ?? '' });
                }
              }}
            >
              {BUDGET_SCOPES.map((scope) => (
                <option key={scope.value} value={scope.value}>
                  {scope.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={budgetScopeLabel(draft.scopeKind)} htmlFor="budget-target">
            <NativeSelect
              id="budget-target"
              value={draft.targetId}
              disabled={options.length === 0}
              onChange={(event) => patch({ targetId: event.target.value })}
            >
              {options.length === 0 ? <option value="">None yet</option> : null}
              {options.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4">
        <Field label="Monthly cap, USD" htmlFor="budget-cap">
          <Input
            id="budget-cap"
            type="number"
            min={0}
            step="0.01"
            value={draft.hardCapUsd}
            onChange={(event) => patch({ hardCapUsd: event.target.value })}
          />
        </Field>
        <Field label="Warn at, percent" htmlFor="budget-warning">
          <Input
            id="budget-warning"
            type="number"
            min={1}
            max={100}
            value={draft.warningPct}
            onChange={(event) => patch({ warningPct: event.target.value })}
          />
        </Field>
      </div>
      <label className="flex items-center gap-3 text-body-sm">
        <input
          type="checkbox"
          checked={draft.autoPause}
          onChange={(event) => patch({ autoPause: event.target.checked })}
        />
        Pause the whole company when the cap is reached
      </label>
      <Field
        label="Ask me above, USD"
        htmlFor="budget-approval"
        hint="Optional. Past this amount, work waits for your approval. Without it, the cap is final."
      >
        <Input
          id="budget-approval"
          type="number"
          min={0}
          step="0.01"
          value={draft.approvalAboveUsd}
          onChange={(event) => patch({ approvalAboveUsd: event.target.value })}
        />
      </Field>
    </FormDialog>
  );
}
