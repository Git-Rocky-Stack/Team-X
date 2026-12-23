/**
 * Decides whether budgets let work start, asks for approval where a policy wants
 * one, and pauses or resumes a workspace to match its budgets.
 */

import type {
  ActorKind,
  ApprovalItem,
  BudgetApprovalRequestedPayload,
  BudgetCompanyPausedPayload,
  BudgetPolicy,
  BudgetPolicySummary,
  BudgetScopeKind,
  EventType,
} from '@team-x/shared-types';

import { parseRecord } from '../db/json-columns.js';
import type { ApprovalItemRow, BudgetsRepo } from '../db/repos/budgets.js';

import { currentMonthlyWindow, rowToBudgetPolicy } from './budget-records.js';

export interface BudgetAdmissionInput {
  companyId: string;
  employeeId?: string | null;
  routineId?: string | null;
  executionKind: 'routine' | 'agentic' | 'copilot';
}

export interface BudgetAdmissionResult {
  allowed: boolean;
  policy: BudgetPolicySummary | null;
  /** Why the work may not start, in words for the person. Null when it may. */
  reason: string | null;
  approvalItem: ApprovalItem | null;
}

export interface BudgetOrchestrator {
  /**
   * Resolves once no new work starts. It must not wait for running turns to end:
   * a runtime turn checks its budget while it runs, and would wait for itself.
   */
  pauseCompany(companyId: string): Promise<void>;
  /** Lifts the budget pause only; a meeting or a person may still hold the workspace. */
  resumeCompany?(companyId: string): void;
  isPausedForBudget?(companyId: string): boolean;
  /** Looks again at turns that wait for a budget decision. */
  retryHeldTurns?(): void;
}

export interface BudgetAdmissionDeps {
  budgetsRepo: BudgetsRepo;
  getSummary(policy: BudgetPolicy, referenceMs: number): BudgetPolicySummary;
  hydrateApprovalItem(row: ApprovalItemRow): ApprovalItem;
  getEmployeeName(employeeId: string): string | null;
  getRuntimeProfileId(employeeId: string): string | null;
  emit<T>(
    type: EventType,
    companyId: string,
    actorId: string,
    actorKind: ActorKind,
    payload: T,
  ): void;
  orchestrator?: BudgetOrchestrator;
  now(): number;
  logger: { warn(msg: string, err?: unknown): void };
}

const ALLOWED: BudgetAdmissionResult = {
  allowed: true,
  policy: null,
  reason: null,
  approvalItem: null,
};

/** Dollars for a sentence: whole cents, with more digits for a smaller amount. */
function spokenUsd(value: string): string {
  const amount = Number(value);
  return `$${amount.toFixed(amount > 0 && amount < 0.01 ? 4 : 2)}`;
}

/** Whether this approval was asked for at the cap that still applies. */
function wasAskedAtCap(row: ApprovalItemRow, policy: BudgetPolicySummary): boolean {
  const asked = parseRecord(row.payloadJson);
  const hardCap = Number(policy.hardCapUsd);
  return Number(asked?.hardCapUsd) === hardCap && Number(asked?.currentSpendUsd) >= hardCap;
}

export function createBudgetAdmission(deps: BudgetAdmissionDeps) {
  const { budgetsRepo, getSummary, hydrateApprovalItem, emit, orchestrator, now, logger } = deps;

  function nameBudget(policy: BudgetPolicy): string {
    switch (policy.scopeKind) {
      case 'company':
        return 'the workspace budget';
      case 'employee':
        return `${deps.getEmployeeName(policy.scopeRefId) ?? 'this employee'}'s budget`;
      case 'runtime-profile':
        return "this runtime profile's budget";
      case 'routine':
        return "this routine's budget";
    }
  }

  function describeSpend(policy: BudgetPolicySummary): string {
    return `${spokenUsd(policy.currentSpendUsd)} of ${spokenUsd(policy.hardCapUsd)} this month`;
  }

  /** The person's last decision this month about the line the policy has now reached. */
  function findDecision(policy: BudgetPolicySummary, referenceMs: number): ApprovalItem | null {
    const { startAt, endAt } = currentMonthlyWindow(referenceMs);
    const decided = budgetsRepo
      .listApprovalItemsForSubject(policy.companyId, 'budget-exception', 'budget-policy', policy.id)
      .find(
        (row) =>
          row.status !== 'pending' &&
          row.createdAt >= startAt &&
          row.createdAt <= endAt &&
          (policy.alertLevel !== 'exceeded' || wasAskedAtCap(row, policy)),
      );
    return decided ? hydrateApprovalItem(decided) : null;
  }

  /** Asks for approval once per line reached: one that waits from below the cap is brought up to date. */
  function requestApproval(
    policy: BudgetPolicySummary,
    requestedByEmployeeId?: string | null,
  ): ApprovalItem {
    const atCap = policy.alertLevel === 'exceeded';
    const details = {
      priority: atCap ? ('critical' as const) : ('high' as const),
      summary: `Budget approval required for ${nameBudget(policy)}.`,
      payloadJson: JSON.stringify({
        budgetPolicyId: policy.id,
        scopeKind: policy.scopeKind,
        scopeRefId: policy.scopeRefId,
        currentSpendUsd: policy.currentSpendUsd,
        requireApprovalAboveUsd: policy.approvalSpendUsd,
        hardCapUsd: policy.hardCapUsd,
      }),
    };

    const waiting = budgetsRepo.findPendingApprovalItem(
      policy.companyId,
      'budget-exception',
      'budget-policy',
      policy.id,
    );
    if (waiting && (!atCap || wasAskedAtCap(waiting, policy))) return hydrateApprovalItem(waiting);

    let itemId: string;
    if (waiting) {
      itemId = waiting.id;
      budgetsRepo.updateApprovalItem(itemId, details);
    } else {
      itemId = budgetsRepo.createApprovalItem({
        companyId: policy.companyId,
        kind: 'budget-exception',
        requestedByEmployeeId: requestedByEmployeeId ?? null,
        requestedByOperatorId: null,
        subjectRefKind: 'budget-policy',
        subjectRefId: policy.id,
        createdAt: now(),
        ...details,
      });
    }

    emit<BudgetApprovalRequestedPayload>(
      'budget.approvalRequested',
      policy.companyId,
      policy.id,
      'system',
      {
        budgetPolicyId: policy.id,
        approvalItemId: itemId,
        scopeKind: policy.scopeKind,
        scopeRefId: policy.scopeRefId,
        currentSpendUsd: Number(policy.currentSpendUsd),
        requireApprovalAboveUsd: Number(policy.approvalSpendUsd ?? '0'),
      },
    );

    const item = budgetsRepo.getApprovalItemById(itemId);
    if (!item) throw new Error(`[budgets] approval item disappeared: ${itemId}`);
    return hydrateApprovalItem(item);
  }

  async function pauseCompany(policy: BudgetPolicySummary, reason: string): Promise<void> {
    if (!orchestrator || orchestrator.isPausedForBudget?.(policy.companyId)) return;
    try {
      await orchestrator.pauseCompany(policy.companyId);
    } catch (err) {
      logger.warn('[budgets] pauseCompany failed', err);
      return;
    }
    emit<BudgetCompanyPausedPayload>(
      'budget.companyPaused',
      policy.companyId,
      policy.id,
      'system',
      {
        budgetPolicyId: policy.id,
        scopeKind: policy.scopeKind,
        scopeRefId: policy.scopeRefId,
        currentSpendUsd: Number(policy.currentSpendUsd),
        hardCapUsd: Number(policy.hardCapUsd),
        reason,
      },
    );
  }

  /** An enabled auto-pause policy that is at its cap and was not approved past it. */
  function findPausingPolicy(companyId: string): BudgetPolicySummary | null {
    const referenceMs = now();
    return (
      budgetsRepo
        .listPoliciesByCompany(companyId)
        .map(rowToBudgetPolicy)
        .filter((policy) => policy.enabled && policy.autoPause)
        .map((policy) => getSummary(policy, referenceMs))
        .find(
          (policy) =>
            policy.alertLevel === 'exceeded' &&
            findDecision(policy, referenceMs)?.status !== 'approved',
        ) ?? null
    );
  }

  /**
   * Makes the budget pause match the budgets as they stand, and gives turns that
   * waited for a decision another look. Called whenever a budget, an approval or
   * the month changes.
   */
  async function reevaluateCompanyPause(companyId: string): Promise<void> {
    const pausing = findPausingPolicy(companyId);
    if (pausing) await pauseCompany(pausing, `${nameBudget(pausing)} is used up`);
    else orchestrator?.resumeCompany?.(companyId);
    orchestrator?.retryHeldTurns?.();
  }

  function collectPolicies(input: BudgetAdmissionInput): BudgetPolicy[] {
    const { companyId, employeeId, routineId } = input;
    const scopes: Array<[BudgetScopeKind, string | null | undefined]> = [
      ['company', companyId],
      ['employee', employeeId],
      ['runtime-profile', employeeId ? deps.getRuntimeProfileId(employeeId) : null],
      ['routine', routineId],
    ];
    return scopes.flatMap(([scopeKind, scopeRefId]) => {
      const row = scopeRefId ? budgetsRepo.findPolicy(companyId, scopeKind, scopeRefId) : null;
      return row?.enabled ? [rowToBudgetPolicy(row)] : [];
    });
  }

  /** The verdict of a policy that has reached its approval line or its cap. */
  async function judge(
    policy: BudgetPolicySummary,
    input: BudgetAdmissionInput,
    referenceMs: number,
  ): Promise<BudgetAdmissionResult> {
    const decision = findDecision(policy, referenceMs);
    if (decision?.status === 'approved') {
      return { allowed: true, policy, reason: null, approvalItem: decision };
    }

    const budget = nameBudget(policy);
    const atCap = policy.alertLevel === 'exceeded';
    if (atCap && policy.autoPause) await pauseCompany(policy, `${budget} is used up`);

    if (decision) {
      const verb = decision.status === 'denied' ? 'denied' : 'dismissed';
      return {
        allowed: false,
        policy,
        reason: `You ${verb} more spending on ${budget} this month. Raise the budget in Autonomy, Budgets to let work go on.`,
        approvalItem: decision,
      };
    }
    if (atCap && !policy.approvalSpendUsd) {
      return {
        allowed: false,
        policy,
        reason: `Budget cap reached: ${budget} has used ${describeSpend(policy)}. Raise it in Autonomy, Budgets to let work go on.`,
        approvalItem: null,
      };
    }
    return {
      allowed: false,
      policy,
      reason: `Budget approval required: ${budget} has used ${describeSpend(policy)}. Decide in Autonomy, Approvals.`,
      approvalItem: requestApproval(policy, input.employeeId),
    };
  }

  async function assertExecutionAllowed(
    input: BudgetAdmissionInput,
  ): Promise<BudgetAdmissionResult> {
    const referenceMs = now();
    const summaries = collectPolicies(input).map((policy) => getSummary(policy, referenceMs));
    const reached = [
      ...summaries.filter((policy) => policy.alertLevel === 'exceeded'),
      ...summaries.filter((policy) => policy.alertLevel === 'approval-required'),
    ];

    let verdict = ALLOWED;
    for (const policy of reached) {
      verdict = await judge(policy, input, referenceMs);
      if (!verdict.allowed) return verdict;
    }
    return verdict;
  }

  return { assertExecutionAllowed, requestApproval, reevaluateCompanyPause };
}
