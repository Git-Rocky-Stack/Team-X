import type { BudgetPolicy, BudgetScopeKind } from '@team-x/shared-types';

export interface BudgetDraft {
  scopeKind: BudgetScopeKind;
  targetId: string;
  hardCapUsd: string;
  warningPct: string;
  /** Empty when spend never needs a person's approval. */
  approvalAboveUsd: string;
  autoPause: boolean;
}

export function emptyBudgetDraft(companyId: string): BudgetDraft {
  return {
    scopeKind: 'company',
    targetId: companyId,
    hardCapUsd: '25',
    warningPct: '80',
    approvalAboveUsd: '',
    autoPause: false,
  };
}

/** Stored amounts carry six decimals; a form shows them the way a person types them. */
const typed = (amount: string) => String(Number(amount));

export function draftFromPolicy(policy: BudgetPolicy): BudgetDraft {
  return {
    scopeKind: policy.scopeKind,
    targetId: policy.scopeRefId,
    hardCapUsd: typed(policy.hardCapUsd),
    warningPct: String(policy.warningThresholdPct),
    approvalAboveUsd: policy.requireApprovalAboveUsd ? typed(policy.requireApprovalAboveUsd) : '',
    autoPause: policy.autoPause,
  };
}

const isAmount = (value: string) => value.trim() !== '' && Number(value) >= 0;

/** Mirrors what the budget service accepts, so a bad amount never leaves the form. */
export function isBudgetDraftValid(draft: BudgetDraft): boolean {
  const pct = Number(draft.warningPct);
  return (
    draft.targetId !== '' &&
    isAmount(draft.hardCapUsd) &&
    Number.isInteger(pct) &&
    pct >= 1 &&
    pct <= 100 &&
    (draft.approvalAboveUsd.trim() === '' || isAmount(draft.approvalAboveUsd))
  );
}

/** The part of a budget that can still change once it exists. */
export function budgetTerms(draft: BudgetDraft) {
  return {
    hardCapUsd: draft.hardCapUsd.trim(),
    warningThresholdPct: Number(draft.warningPct),
    autoPause: draft.autoPause,
    requireApprovalAboveUsd: draft.approvalAboveUsd.trim() || null,
  };
}
