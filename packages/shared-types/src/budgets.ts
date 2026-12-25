/** Budget policies, their ledger, and what is known about the cost of a run. */

export const BUDGET_SCOPE_KINDS = ['company', 'employee', 'runtime-profile', 'routine'] as const;
export type BudgetScopeKind = (typeof BUDGET_SCOPE_KINDS)[number];

export const BUDGET_POLICY_PERIODS = ['monthly'] as const;
export type BudgetPolicyPeriod = (typeof BUDGET_POLICY_PERIODS)[number];

export const BUDGET_ALERT_LEVELS = ['ok', 'warning', 'approval-required', 'exceeded'] as const;
export type BudgetAlertLevel = (typeof BUDGET_ALERT_LEVELS)[number];

/**
 * How sure the app is of a cost.
 *
 * `known`: a real price, or a model on this machine that costs nothing.
 * `estimated`: worked out from the text of a reply that was cut short.
 * `unknown`: the model or runtime has no price here. The amount is stored as 0
 * and must never be shown as free.
 */
export const COST_STATUSES = ['known', 'estimated', 'unknown'] as const;
export type CostStatus = (typeof COST_STATUSES)[number];

export interface BudgetPolicy {
  id: string;
  companyId: string;
  scopeKind: BudgetScopeKind;
  scopeRefId: string;
  period: BudgetPolicyPeriod;
  hardCapUsd: string;
  warningThresholdPct: number;
  autoPause: boolean;
  requireApprovalAboveUsd: string | null;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface BudgetLedgerEntry {
  id: string;
  companyId: string;
  budgetPolicyId: string | null;
  scopeKind: BudgetScopeKind;
  scopeRefId: string;
  runId: string;
  runKind: 'work' | 'agentic' | 'copilot';
  threadId: string | null;
  employeeId: string;
  runtimeProfileId: string | null;
  routineId: string | null;
  provider: string;
  model: string;
  amountUsd: string;
  /** `unknown` means `amountUsd` is 0 because there was no price, not because it was free. */
  costStatus: CostStatus;
  occurredAt: number;
  createdAt: number;
}

export interface BudgetPolicySummary extends BudgetPolicy {
  currentSpendUsd: string;
  remainingUsd: string;
  warningSpendUsd: string;
  approvalSpendUsd: string | null;
  alertLevel: BudgetAlertLevel;
  /** Runs this month whose price is unknown, at least for a part. The cap cannot fully count them. */
  unpricedRunCount: number;
  /** The models or runtimes those runs used, each once. */
  unpricedModels: string[];
  /** Runs this month whose cost is an estimate, already part of `currentSpendUsd`. */
  estimatedRunCount: number;
}

export interface BudgetProviderMixRow {
  provider: string;
  amountUsd: string;
}

export interface BudgetOverview {
  companyId: string;
  period: BudgetPolicyPeriod;
  periodStartAt: number;
  periodEndAt: number;
  companySpendUsd: string;
  activePolicyCount: number;
  warningCount: number;
  exceededCount: number;
  pendingApprovalCount: number;
  /** Runs in the whole workspace this month whose price is unknown. */
  unpricedRunCount: number;
  providerMix: BudgetProviderMixRow[];
  policySummaries: BudgetPolicySummary[];
}

// Payloads of the `budget.*` events.

export interface BudgetPolicyCreatedPayload {
  budgetPolicyId: string;
  scopeKind: string;
  scopeRefId: string;
  hardCapUsd: number;
  warningThresholdPct: number;
  requireApprovalAboveUsd: number | null;
  autoPause: boolean;
}

export interface BudgetPolicyUpdatedPayload extends BudgetPolicyCreatedPayload {}

export interface BudgetPolicyDeletedPayload {
  budgetPolicyId: string;
  scopeKind: string;
  scopeRefId: string;
}

export interface BudgetWarningPayload {
  budgetPolicyId: string;
  scopeKind: string;
  scopeRefId: string;
  currentSpendUsd: number;
  hardCapUsd: number;
  warningThresholdPct: number;
}

export interface BudgetExceededPayload {
  budgetPolicyId: string;
  scopeKind: string;
  scopeRefId: string;
  currentSpendUsd: number;
  hardCapUsd: number;
}

export interface BudgetApprovalRequestedPayload {
  budgetPolicyId: string;
  approvalItemId: string;
  scopeKind: string;
  scopeRefId: string;
  currentSpendUsd: number;
  requireApprovalAboveUsd: number;
}

/** A request nobody decided was closed: a new month began, or the budget no longer asks. */
export interface BudgetApprovalExpiredPayload {
  budgetPolicyId: string;
  approvalItemId: string;
}

export interface BudgetCompanyPausedPayload {
  budgetPolicyId: string;
  scopeKind: string;
  scopeRefId: string;
  currentSpendUsd: number;
  hardCapUsd: number;
  reason: string;
}
