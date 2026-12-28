/**
 * Decides whether budgets let work start, asks for approval where a policy wants
 * one, and pauses or resumes a workspace to match its budgets.
 */

import type {
  ActorKind,
  ApprovalItem,
  BudgetApprovalExpiredPayload,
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

/** Whose budgets a piece of work counts against. */
export interface BudgetPayer {
  companyId: string;
  employeeId?: string | null;
  routineId?: string | null;
  /** The ticket or the conversation of the work. A routine pays for the tickets it opened. */
  ticketId?: string | null;
  threadId?: string | null;
  /** The profile its model calls go through. Left out, it is the one the employee has now. */
  runtimeProfileId?: string | null;
  /** The run that asks whether it may go on. It counts against what it was opened for. */
  runId?: string | null;
}

/** Whose run has just been entered. */
export interface BudgetSpender {
  employeeId: string;
  /** The budgets that its cost brought to a line where a person decides. */
  reached: readonly BudgetPolicy[];
}

/** What entering the missing costs of a workspace came to. */
export interface SettledSpend {
  /** False when some of it could not be entered. */
  isSettled: boolean;
  spenders: readonly BudgetSpender[];
}

export interface BudgetAdmissionInput extends BudgetPayer {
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
  findRoutineId(payer: BudgetPayer): string | null;
  emit<T>(
    type: EventType,
    companyId: string,
    actorId: string,
    actorKind: ActorKind,
    payload: T,
  ): void;
  /** Who pays for a run that is open. */
  getBill(runId: string): { runtimeProfileId: string | null; ticketId: string | null } | null;
  /** Enters what finished runs cost where that is still missing. The caller follows it up. */
  settleSpend(companyId: string): SettledSpend;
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

/** The budgets show less than was spent, so none of them can say yes. */
const NOT_SETTLED: BudgetAdmissionResult = {
  ...ALLOWED,
  allowed: false,
  reason:
    'Team-X could not save what an earlier run cost, so it cannot tell whether a budget is used up. Try again in a moment.',
};

/** Dollars for a sentence: whole cents, with more digits for a smaller amount. */
function spokenUsd(value: string): string {
  const amount = Number(value);
  return `$${amount.toFixed(amount > 0 && amount < 0.01 ? 4 : 2)}`;
}

/** Whether the spend is past the approval line or the cap. */
const hasReachedLine = ({ alertLevel }: BudgetPolicySummary) =>
  alertLevel === 'exceeded' || alertLevel === 'approval-required';

/** How the budget a request was made for compares with the budget as it stands. */
function compareRequest(row: ApprovalItemRow, policy: BudgetPolicySummary) {
  const asked = parseRecord(row.payloadJson);
  const hardCap = Number(asked?.hardCapUsd);
  return {
    sameCap: hardCap === Number(policy.hardCapUsd),
    sameLine: Number(asked?.requireApprovalAboveUsd) === Number(policy.approvalSpendUsd),
    wasAtCap: Number(asked?.currentSpendUsd) >= hardCap,
  };
}

/**
 * Whether a decision is about the line the policy has reached now. At the cap
 * that is this cap. Below it, it is the approval line; a refusal also ends when
 * the cap changes, because raising the budget is what a refusal asks for.
 */
function isDecisionOnLine(row: ApprovalItemRow, policy: BudgetPolicySummary): boolean {
  const { sameCap, sameLine, wasAtCap } = compareRequest(row, policy);
  if (policy.alertLevel === 'exceeded') return sameCap && wasAtCap;
  return sameLine && (sameCap || row.status === 'approved');
}

/** Whether a waiting request shows the budget as it stands. */
function isUpToDate(row: ApprovalItemRow, policy: BudgetPolicySummary): boolean {
  const { sameCap, sameLine, wasAtCap } = compareRequest(row, policy);
  return sameCap && sameLine && (wasAtCap || policy.alertLevel !== 'exceeded');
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

  /**
   * The person's last decision this month about the line the policy has now
   * reached. A budget that never asks has none: its cap is final.
   */
  function findDecision(policy: BudgetPolicySummary, referenceMs: number): ApprovalItem | null {
    if (!policy.approvalSpendUsd) return null;
    const { startAt, endAt } = currentMonthlyWindow(referenceMs);
    const decided = budgetsRepo
      .listApprovalItemsForSubject(policy.companyId, 'budget-exception', 'budget-policy', policy.id)
      .find(
        (row) =>
          row.status !== 'pending' &&
          row.status !== 'expired' &&
          row.createdAt >= startAt &&
          row.createdAt <= endAt &&
          isDecisionOnLine(row, policy),
      );
    return decided ? hydrateApprovalItem(decided) : null;
  }

  /** Closes a request nobody decided, because there is nothing left to decide. It stays as history. */
  function expireRequest(row: ApprovalItemRow): void {
    budgetsRepo.resolveApprovalItem({ itemId: row.id, status: 'expired' });
    emit<BudgetApprovalExpiredPayload>(
      'budget.approvalExpired',
      row.companyId,
      row.subjectRefId,
      'system',
      { budgetPolicyId: row.subjectRefId, approvalItemId: row.id },
    );
  }

  /** The request that waits for a decision about this month. An earlier month's expires. */
  function findWaitingRequest(policy: BudgetPolicySummary): ApprovalItemRow | null {
    const { startAt } = currentMonthlyWindow(now());
    const rows = budgetsRepo.listApprovalItemsForSubject(
      policy.companyId,
      'budget-exception',
      'budget-policy',
      policy.id,
      'pending',
    );
    for (const row of rows) if (row.createdAt < startAt) expireRequest(row);
    return rows.find((row) => row.createdAt >= startAt) ?? null;
  }

  /**
   * Asks for approval once per line reached. When the terms have changed since,
   * the old request expires and a new one is made. It must not change under its
   * id: a click on what the person still sees would then allow something else.
   */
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

    const waiting = findWaitingRequest(policy);
    if (waiting && isUpToDate(waiting, policy)) return hydrateApprovalItem(waiting);

    if (waiting) expireRequest(waiting);
    const itemId = budgetsRepo.createApprovalItem({
      companyId: policy.companyId,
      kind: 'budget-exception',
      requestedByEmployeeId: requestedByEmployeeId ?? waiting?.requestedByEmployeeId ?? null,
      requestedByOperatorId: null,
      subjectRefKind: 'budget-policy',
      subjectRefId: policy.id,
      createdAt: now(),
      ...details,
    });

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

  /**
   * Leaves one request for each budget that needs a decision now, and none for
   * any other. A paused workspace starts no turn that could ask, so the pause
   * must not come without the request that ends it. Where one of the
   * `spenders` has reached the line, it is asked in their name.
   */
  function matchRequests(
    companyId: string,
    undecided: readonly BudgetPolicySummary[],
    spenders: readonly BudgetSpender[],
  ): void {
    const asking = new Set(undecided.map((policy) => policy.id));
    for (const row of budgetsRepo.listApprovalItems(companyId, 'budget-exception', 'pending')) {
      if (!asking.has(row.subjectRefId)) expireRequest(row);
    }
    for (const policy of undecided) {
      const spender = spenders.find(({ reached }) => reached.some(({ id }) => id === policy.id));
      requestApproval(policy, spender?.employeeId);
    }
  }

  /**
   * Makes the budget pause and the waiting requests match the budgets as they
   * stand, and gives turns that waited for a decision another look. Called at
   * start-up, whenever a budget, an approval or the month changes, and once the runs of
   * `spenders` are entered.
   */
  async function reevaluateCompanyPause(
    companyId: string,
    spenders: readonly BudgetSpender[] = [],
  ): Promise<void> {
    const settled = deps.settleSpend(companyId);
    const referenceMs = now();
    const reached = budgetsRepo
      .listPoliciesByCompany(companyId)
      .map(rowToBudgetPolicy)
      .filter((policy) => policy.enabled)
      .map((policy) => getSummary(policy, referenceMs))
      .filter(hasReachedLine)
      .map((policy) => ({ policy, decision: findDecision(policy, referenceMs) }));

    matchRequests(
      companyId,
      reached
        .filter(({ policy, decision }) => policy.approvalSpendUsd && !decision)
        .map(({ policy }) => policy),
      [...spenders, ...settled.spenders],
    );

    // At its cap, set to pause, and not approved past it.
    const pausing = reached.find(
      ({ policy, decision }) =>
        policy.autoPause && policy.alertLevel === 'exceeded' && decision?.status !== 'approved',
    )?.policy;
    if (pausing) await pauseCompany(pausing, `${nameBudget(pausing)} is used up`);
    else orchestrator?.resumeCompany?.(companyId);
    orchestrator?.retryHeldTurns?.();
  }

  /** Brings the budgets up to date before they are asked. False when that failed. */
  function settle(companyId: string): boolean {
    const { isSettled, spenders } = deps.settleSpend(companyId);
    if (spenders.length > 0) {
      void reevaluateCompanyPause(companyId, spenders).catch((err) =>
        logger.warn('[budgets] could not follow what a run cost', err),
      );
    }
    return isSettled;
  }

  function collectPolicies(payer: BudgetPayer): BudgetPolicy[] {
    const { companyId, employeeId } = payer;
    const { runtimeProfileId = employeeId ? deps.getRuntimeProfileId(employeeId) : null } = payer;
    const bill = payer.runId ? deps.getBill(payer.runId) : null;
    const scopes: Array<[BudgetScopeKind, string | null | undefined]> = [
      ['company', companyId],
      ['employee', employeeId],
      ['runtime-profile', bill ? bill.runtimeProfileId : runtimeProfileId],
      ['routine', deps.findRoutineId({ ...payer, ticketId: bill?.ticketId ?? payer.ticketId })],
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
    const isSettled = settle(input.companyId);
    const policies = collectPolicies(input);
    if (!isSettled && policies.length > 0) return NOT_SETTLED;
    const referenceMs = now();
    const summaries = policies.map((policy) => getSummary(policy, referenceMs));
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

  /**
   * Whether a cap holds this work back, for helper calls. Unlike
   * `assertExecutionAllowed` it only looks: it never pauses or asks.
   */
  function isCapReached(payer: BudgetPayer): boolean {
    const isSettled = settle(payer.companyId);
    const policies = collectPolicies(payer);
    if (!isSettled) return policies.length > 0;
    const referenceMs = now();
    return policies
      .map((policy) => getSummary(policy, referenceMs))
      .some(
        (policy) =>
          policy.alertLevel === 'exceeded' &&
          findDecision(policy, referenceMs)?.status !== 'approved',
      );
  }

  return { assertExecutionAllowed, isCapReached, reevaluateCompanyPause };
}
