/** Budget rows as the app speaks of them: mapping, money, the month, and a policy's standing. */

import type {
  ApprovalDecision,
  ApprovalItem,
  BudgetAlertLevel,
  BudgetLedgerEntry,
  BudgetPolicy,
  BudgetPolicyPeriod,
  BudgetPolicySummary,
  BudgetScopeKind,
  CostStatus,
} from '@team-x/shared-types';

import { parseRecord } from '../db/json-columns.js';
import type {
  ApprovalDecisionRow,
  ApprovalItemRow,
  BudgetLedgerEntryRow,
  BudgetPolicyRow,
  UncertainSpend,
} from '../db/repos/budgets.js';

export function formatUsd(value: number): string {
  return Number.isFinite(value) ? value.toFixed(6) : '0.000000';
}

/** As exact as an amount is stored. A sum of floats can miss a line it has reached. */
export const roundUsd = (value: number): number => Number(formatUsd(value));

const SMALLEST_USD = 0.000001;

/** What a run counts for in a budget, while it is open and once it is entered. */
export const chargedUsd = (costUsd: number): number => Math.max(0, roundUsd(costUsd));

export function parseUsd(value: string | null | undefined, label: string): number {
  const parsed = Number(value ?? '');
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`[budgets] ${label} must be a non-negative USD amount`);
  }
  return parsed;
}

export function normalizeUsdInput(
  value: string | null | undefined,
  label: string,
): string | null | undefined {
  if (value === null) return null;
  if (value === undefined) return undefined;
  return formatUsd(parseUsd(value, label));
}

export function normalizeThreshold(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value < 1 || value > 100) {
    throw new Error('[budgets] warningThresholdPct must be between 1 and 100');
  }
  return Math.round(value);
}

export function currentMonthlyWindow(nowMs: number): { startAt: number; endAt: number } {
  const start = new Date(nowMs);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime());
  end.setMonth(end.getMonth() + 1);
  end.setMilliseconds(end.getMilliseconds() - 1);
  return {
    startAt: start.getTime(),
    endAt: end.getTime(),
  };
}

export function rowToBudgetPolicy(row: BudgetPolicyRow): BudgetPolicy {
  return {
    id: row.id,
    companyId: row.companyId,
    scopeKind: row.scopeKind as BudgetScopeKind,
    scopeRefId: row.scopeRefId,
    period: row.period as BudgetPolicyPeriod,
    hardCapUsd: row.hardCapUsd,
    warningThresholdPct: row.warningThresholdPct,
    autoPause: row.autoPause,
    requireApprovalAboveUsd: row.requireApprovalAboveUsd,
    enabled: row.enabled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function rowToBudgetLedgerEntry(row: BudgetLedgerEntryRow): BudgetLedgerEntry {
  return {
    id: row.id,
    companyId: row.companyId,
    budgetPolicyId: row.budgetPolicyId,
    scopeKind: row.scopeKind as BudgetScopeKind,
    scopeRefId: row.scopeRefId,
    runId: row.runId,
    runKind: row.runKind as BudgetLedgerEntry['runKind'],
    threadId: row.threadId,
    employeeId: row.employeeId,
    runtimeProfileId: row.runtimeProfileId,
    routineId: row.routineId,
    provider: row.provider,
    model: row.model,
    amountUsd: row.amountUsd,
    costStatus: row.costStatus as CostStatus,
    occurredAt: row.occurredAt,
    createdAt: row.createdAt,
  };
}

export function rowToApprovalItem(row: ApprovalItemRow): ApprovalItem {
  return {
    id: row.id,
    companyId: row.companyId,
    kind: row.kind as ApprovalItem['kind'],
    status: row.status as ApprovalItem['status'],
    priority: row.priority as ApprovalItem['priority'],
    requestedByOperatorId: row.requestedByOperatorId,
    requestedByEmployeeId: row.requestedByEmployeeId,
    subjectRefKind: row.subjectRefKind as ApprovalItem['subjectRefKind'],
    subjectRefId: row.subjectRefId,
    summary: row.summary,
    payload: parseRecord(row.payloadJson),
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  };
}

export function rowToApprovalDecision(row: ApprovalDecisionRow): ApprovalDecision {
  return {
    id: row.id,
    companyId: row.companyId,
    approvalKind: row.approvalKind as ApprovalDecision['approvalKind'],
    approvalRefId: row.approvalRefId,
    decision: row.decision as ApprovalDecision['decision'],
    decidedByOperatorId: row.decidedByOperatorId,
    rationale: row.rationale,
    payload: parseRecord(row.payloadJson),
    createdAt: row.createdAt,
  };
}

/** Where a policy stands this period: its spend, its lines, and what the spend leaves out. */
export function summarizePolicy(
  policy: BudgetPolicy,
  spentUsd: number,
  uncertain: UncertainSpend,
): BudgetPolicySummary {
  const spend = roundUsd(spentUsd);
  const hardCap = Number(policy.hardCapUsd);
  // Nothing spent is never a reason to warn.
  const warningSpend = Math.max(
    roundUsd(hardCap * (policy.warningThresholdPct / 100)),
    Math.min(hardCap, SMALLEST_USD),
  );
  const approvalSpend = policy.requireApprovalAboveUsd
    ? Number(policy.requireApprovalAboveUsd)
    : null;

  let alertLevel: BudgetAlertLevel = 'ok';
  if (spend >= hardCap) {
    alertLevel = 'exceeded';
  } else if (approvalSpend !== null && spend >= approvalSpend) {
    alertLevel = 'approval-required';
  } else if (spend >= warningSpend) {
    alertLevel = 'warning';
  }

  return {
    ...policy,
    currentSpendUsd: formatUsd(spend),
    remainingUsd: formatUsd(Math.max(0, hardCap - spend)),
    warningSpendUsd: formatUsd(warningSpend),
    approvalSpendUsd: approvalSpend === null ? null : formatUsd(approvalSpend),
    alertLevel,
    ...uncertain,
  };
}
