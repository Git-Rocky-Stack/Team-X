import type {
  ActorKind,
  ApprovalItem,
  ApprovalItemStatus,
  BudgetExceededPayload,
  BudgetLedgerEntry,
  BudgetOverview,
  BudgetPolicy,
  BudgetPolicyCreatedPayload,
  BudgetPolicyDeletedPayload,
  BudgetPolicyPeriod,
  BudgetPolicySummary,
  BudgetPolicyUpdatedPayload,
  BudgetScopeKind,
  BudgetWarningPayload,
  CostStatus,
  EventType,
} from '@team-x/shared-types';

import { HUMAN_USER_ID } from '../db/human-user.js';
import type { ApprovalItemRow, BudgetsRepo } from '../db/repos/budgets.js';
import type { EmployeeRow } from '../db/repos/employees.js';
import type { RoutineRunRow } from '../db/repos/routines.js';
import type { RunRow, RunsRepo } from '../db/repos/runs.js';
import type { TicketRow } from '../db/repos/tickets.js';

import {
  type BudgetAdmissionInput,
  type BudgetAdmissionResult,
  type BudgetOrchestrator,
  type BudgetPayer,
  type BudgetSpender,
  type SettledSpend,
  createBudgetAdmission,
} from './budget-admission.js';
import {
  chargedUsd,
  currentMonthlyWindow,
  formatUsd,
  normalizeThreshold,
  normalizeUsdInput,
  parseUsd,
  roundUsd,
  rowToApprovalDecision,
  rowToApprovalItem,
  rowToBudgetLedgerEntry,
  rowToBudgetPolicy,
  summarizePolicy,
} from './budget-records.js';

export interface CreateBudgetPolicyInput {
  companyId: string;
  scopeKind: BudgetScopeKind;
  scopeRefId: string;
  period?: BudgetPolicyPeriod;
  hardCapUsd: string;
  warningThresholdPct?: number;
  autoPause?: boolean;
  requireApprovalAboveUsd?: string | null;
  enabled?: boolean;
}

export interface UpdateBudgetPolicyInput {
  policyId: string;
  hardCapUsd?: string;
  warningThresholdPct?: number;
  autoPause?: boolean;
  requireApprovalAboveUsd?: string | null;
  enabled?: boolean;
}

export interface ListBudgetLedgerEntriesInput {
  companyId: string;
  scopeKind?: BudgetScopeKind;
  scopeRefId?: string;
  limit?: number;
}

export interface ListApprovalItemsInput {
  companyId: string;
  status?: ApprovalItemStatus;
}

export interface BudgetGovernanceServiceDeps {
  budgetsRepo: BudgetsRepo;
  employeesRepo: {
    getById(id: string): EmployeeRow | null;
  };
  runsRepo: Pick<RunsRepo, 'getById' | 'getBill' | 'listUnposted' | 'markPosted'>;
  ticketsRepo: {
    getByThreadId(threadId: string): TicketRow | null;
  };
  routinesRepo: {
    getLatestRunByTicketId(ticketId: string): RoutineRunRow | null;
  };
  runtimeProfilesService: {
    getProfileForEmployee(employeeId: string): { id: string } | null;
  };
  /** Stores all that `work` writes, or, when it throws, nothing of it. */
  runInTransaction: <T>(work: () => T) => T;
  bus?: {
    emit<T>(input: {
      type: EventType;
      companyId: string;
      actorId: string;
      actorKind: ActorKind;
      payload: T;
    }): unknown;
  };
  orchestrator?: BudgetOrchestrator;
  operatorId?: string;
  now?(): number;
  logger?: {
    warn(msg: string, err?: unknown): void;
    error(msg: string, err?: unknown): void;
  };
}

export interface BudgetGovernanceService {
  listPolicies(companyId: string): BudgetPolicy[];
  createPolicy(input: CreateBudgetPolicyInput): string;
  updatePolicy(input: UpdateBudgetPolicyInput): void;
  deletePolicy(policyId: string): void;
  listLedgerEntries(input: ListBudgetLedgerEntriesInput): BudgetLedgerEntry[];
  getOverview(companyId: string): BudgetOverview;
  listApprovalItems(input: ListApprovalItemsInput): ApprovalItem[];
  assertExecutionAllowed(input: BudgetAdmissionInput): Promise<BudgetAdmissionResult>;
  /** Whether a cap stops work for this employee now. It only looks: nothing is asked or paused. */
  isCapReached(payer: BudgetPayer): boolean;
  recordRunSpend(runId: string): Promise<void>;
  /**
   * Counts what an open run has cost until now, for everybody who asks, until that is
   * entered. A run of several model calls can reach a line long before it ends. Leave out
   * what is only estimated yet.
   */
  trackRun(runId: string, spentUsd: () => number): void;
  /** Makes the budget pause match the budgets as they stand now. */
  reevaluateCompanyPause(companyId: string): Promise<void>;
}

export function createBudgetGovernanceService(
  deps: BudgetGovernanceServiceDeps,
): BudgetGovernanceService {
  const {
    budgetsRepo,
    employeesRepo,
    runsRepo,
    ticketsRepo,
    routinesRepo,
    runtimeProfilesService,
    runInTransaction,
    bus,
    orchestrator,
    operatorId = HUMAN_USER_ID,
    now = () => Date.now(),
    logger = console,
  } = deps;

  function emit<T>(
    type: EventType,
    companyId: string,
    actorId: string,
    actorKind: ActorKind,
    payload: T,
  ): void {
    if (!bus) return;
    try {
      bus.emit<T>({ type, companyId, actorId, actorKind, payload });
    } catch (err) {
      logger.warn(`[budgets] ${type} emit failed`, err);
    }
  }

  /** What the ledger says, and `openUsd` that is not in it yet. */
  function getSummary(policy: BudgetPolicy, referenceMs: number, openUsd = 0): BudgetPolicySummary {
    const { startAt, endAt } = currentMonthlyWindow(referenceMs);
    const { companyId, scopeKind, scopeRefId } = policy;
    const enteredUsd = budgetsRepo.sumLedgerAmount(
      companyId,
      scopeKind,
      scopeRefId,
      startAt,
      endAt,
    );
    return summarizePolicy(
      policy,
      Number(enteredUsd) + openUsd,
      budgetsRepo.uncertainSpend(companyId, scopeKind, scopeRefId, startAt, endAt),
    );
  }

  /** Runs that are not stored as ended. `endedAt` is for one whose end could not be stored. */
  const openRuns = new Map<string, { spentUsd: () => number; endedAt: number | null }>();

  /** Counts each run the way it will be entered: the same amount, in the same month. */
  function sumOpenRuns(policy: BudgetPolicy, referenceMs: number): number {
    const { companyId, scopeKind, scopeRefId } = policy;
    const { startAt } = currentMonthlyWindow(referenceMs);
    let sum = 0;
    for (const [runId, { spentUsd, endedAt }] of openRuns) {
      if (endedAt !== null && endedAt < startAt) continue;
      const run = runsRepo.getById(runId);
      const payers = run && findPayers(run);
      if (payers?.companyId !== companyId) continue;
      if (payers.scopes.some(([kind, refId]) => kind === scopeKind && refId === scopeRefId)) {
        sum += chargedUsd(spentUsd());
      }
    }
    return sum;
  }

  function hydrateApprovalItem(row: ApprovalItemRow): ApprovalItem {
    const latestDecision = budgetsRepo.getLatestApprovalDecision(
      row.companyId,
      row.kind as ApprovalItem['kind'],
      row.id,
    );
    return {
      ...rowToApprovalItem(row),
      latestDecision: latestDecision ? rowToApprovalDecision(latestDecision) : null,
    };
  }

  function listPolicies(companyId: string): BudgetPolicy[] {
    return budgetsRepo.listPoliciesByCompany(companyId).map(rowToBudgetPolicy);
  }

  function getOverview(companyId: string): BudgetOverview {
    const referenceMs = now();
    const window = currentMonthlyWindow(referenceMs);
    const policySummaries = listPolicies(companyId).map((policy) =>
      getSummary(policy, referenceMs),
    );
    const activePolicies = policySummaries.filter((policy) => policy.enabled);
    const approvals = budgetsRepo.listApprovalItems(companyId, 'budget-exception', 'pending');

    return {
      companyId,
      period: 'monthly',
      periodStartAt: window.startAt,
      periodEndAt: window.endAt,
      companySpendUsd: budgetsRepo.sumLedgerAmount(
        companyId,
        'company',
        companyId,
        window.startAt,
        window.endAt,
      ),
      activePolicyCount: activePolicies.length,
      warningCount: activePolicies.filter((policy) => policy.alertLevel === 'warning').length,
      exceededCount: activePolicies.filter((policy) => policy.alertLevel === 'exceeded').length,
      pendingApprovalCount: approvals.length,
      unpricedRunCount: budgetsRepo.uncertainSpend(
        companyId,
        'company',
        companyId,
        window.startAt,
        window.endAt,
      ).unpricedRunCount,
      providerMix: budgetsRepo.providerMix(companyId, window.startAt, window.endAt),
      policySummaries,
    };
  }

  function listApprovalItems(input: ListApprovalItemsInput): ApprovalItem[] {
    return budgetsRepo
      .listApprovalItems(input.companyId, 'budget-exception', input.status)
      .map(hydrateApprovalItem);
  }

  /** The routine that pays for this work. What is asked before it and billed after it must agree. */
  function findRoutineId({ routineId, ticketId, threadId }: BudgetPayer): string | null {
    if (routineId) return routineId;
    const paidTicketId = ticketId ?? (threadId ? ticketsRepo.getByThreadId(threadId)?.id : null);
    if (!paidTicketId) return null;
    return routinesRepo.getLatestRunByTicketId(paidTicketId)?.routineId ?? null;
  }

  const { assertExecutionAllowed, isCapReached, reevaluateCompanyPause } = createBudgetAdmission({
    budgetsRepo,
    getSummary: (policy, referenceMs) =>
      getSummary(policy, referenceMs, sumOpenRuns(policy, referenceMs)),
    hydrateApprovalItem,
    getEmployeeName: (employeeId) => employeesRepo.getById(employeeId)?.name ?? null,
    getRuntimeProfileId: (employeeId) =>
      runtimeProfilesService.getProfileForEmployee(employeeId)?.id ?? null,
    findRoutineId,
    getBill: (runId) => runsRepo.getBill(runId),
    settleSpend,
    emit,
    orchestrator,
    now,
    logger,
  });

  /** A changed budget may lift a pause or call for one. The change itself is already saved. */
  function followPolicyChange(companyId: string): void {
    void reevaluateCompanyPause(companyId).catch((err) => {
      logger.warn('[budgets] could not match the pause to the changed budget', err);
    });
  }

  /**
   * Says which lines of a budget were crossed by the last `scopeAmountUsd`. Returns
   * whether a person has to decide about one of them.
   */
  function announceLines(policy: BudgetPolicy, scopeAmountUsd: number): boolean {
    if (!policy.enabled) return false;

    const summary = getSummary(policy, now());
    const currentSpend = Number(summary.currentSpendUsd);
    const previousSpend = Math.max(0, roundUsd(currentSpend - scopeAmountUsd));
    const warningSpend = Number(summary.warningSpendUsd);
    const hardCapSpend = Number(summary.hardCapUsd);

    const reached = (line: number) => previousSpend < line && currentSpend >= line;
    if (reached(warningSpend)) {
      emit<BudgetWarningPayload>('budget.warning', policy.companyId, policy.id, 'system', {
        budgetPolicyId: policy.id,
        scopeKind: policy.scopeKind,
        scopeRefId: policy.scopeRefId,
        currentSpendUsd: currentSpend,
        hardCapUsd: hardCapSpend,
        warningThresholdPct: policy.warningThresholdPct,
      });
    }

    if (reached(hardCapSpend)) {
      emit<BudgetExceededPayload>('budget.exceeded', policy.companyId, policy.id, 'system', {
        budgetPolicyId: policy.id,
        scopeKind: policy.scopeKind,
        scopeRefId: policy.scopeRefId,
        currentSpendUsd: currentSpend,
        hardCapUsd: hardCapSpend,
      });
    }
    const { approvalSpendUsd } = summary;
    return (
      approvalSpendUsd !== null && (reached(Number(approvalSpendUsd)) || reached(hardCapSpend))
    );
  }

  /** Whose budgets a run counts against. What it costs while it is open and what is entered must agree. */
  function findPayers(run: RunRow) {
    const employee = employeesRepo.getById(run.employeeId);
    if (!employee) return null;
    const { companyId } = employee;
    const { employeeId, threadId } = run;
    const bill = runsRepo.getBill(run.id);
    const runtimeProfileId = bill
      ? bill.runtimeProfileId
      : (runtimeProfilesService.getProfileForEmployee(employeeId)?.id ?? null);
    const routineId = findRoutineId({ companyId, ticketId: bill?.ticketId, threadId });
    const scopes: Array<[BudgetScopeKind, string | null]> = [
      ['company', companyId],
      ['employee', employeeId],
      ['runtime-profile', runtimeProfileId],
      ['routine', routineId],
    ];
    return { companyId, runtimeProfileId, routineId, scopes };
  }

  /** What a run added to the budgets it counts against. */
  interface PostedSpend {
    companyId: string;
    policies: BudgetPolicy[];
    amountUsd: number;
    employeeId: string;
    occurredAt: number;
  }

  /**
   * Enters what a run cost in every budget it counts against, or in none of them.
   * Null when there is nothing to enter, or nothing any more.
   */
  function postRunSpend(runId: string): PostedSpend | null {
    const run = runsRepo.getById(runId);
    // A running run has no final cost yet. A cancelled or failed one does: it was
    // billed too, and leaving it out would make the ledger disagree with the runs.
    if (!run || run.status === 'running') return null;
    // From here on the row says what it cost. One that cannot be entered holds work back itself.
    const wasCounted = openRuns.delete(runId);
    const bill = runsRepo.getBill(runId);
    if (bill && bill.postedAt !== null) return null;
    const payers = findPayers(run);
    if (!payers) return null;

    const { companyId, runtimeProfileId, routineId, scopes } = payers;
    const { employeeId, threadId } = run;
    // Entered late, it still counts in the month it was spent in.
    const occurredAt = Math.min(run.endedAt ?? now(), now());
    const costStatus = run.costStatus as CostStatus;
    const amountUsd = chargedUsd(Number(run.costUsd));
    // A run without a price is entered at 0, so the budget can say what it leaves out.
    if (amountUsd === 0 && costStatus !== 'unknown') {
      runsRepo.markPosted(runId);
      return wasCounted ? { companyId, policies: [], amountUsd, employeeId, occurredAt } : null;
    }

    const policies = runInTransaction(() => {
      const charged: BudgetPolicy[] = [];
      for (const [scopeKind, scopeRefId] of scopes) {
        if (!scopeRefId) continue;
        const policy = budgetsRepo.findPolicy(companyId, scopeKind, scopeRefId);
        budgetsRepo.createLedgerEntry({
          companyId,
          budgetPolicyId: policy?.id ?? null,
          scopeKind,
          scopeRefId,
          runId: run.id,
          runKind: run.kind as BudgetLedgerEntry['runKind'],
          threadId,
          employeeId,
          runtimeProfileId,
          routineId,
          provider: run.provider,
          model: run.model,
          amountUsd: formatUsd(amountUsd),
          costStatus,
          occurredAt,
        });
        if (policy) charged.push(rowToBudgetPolicy(policy));
      }
      runsRepo.markPosted(runId);
      return charged;
    });
    return { companyId, policies, amountUsd, employeeId, occurredAt };
  }

  /** Enters a run and says which lines it has crossed, before another one is entered. */
  function enterRunSpend(runId: string): (BudgetSpender & { companyId: string }) | null {
    const posted = postRunSpend(runId);
    if (!posted) return null;
    const { companyId, employeeId, policies, amountUsd, occurredAt } = posted;
    // Last month's lines are of no interest any more.
    const isThisMonth = occurredAt >= currentMonthlyWindow(now()).startAt;
    const reached = isThisMonth
      ? policies.filter((policy) => announceLines(policy, amountUsd))
      : [];
    return { companyId, employeeId, reached };
  }

  /**
   * The pause and the requests must match also when a run has crossed no line: others may
   * have asked while it ran, and what it cost then counted too.
   */
  async function recordRunSpend(runId: string): Promise<void> {
    const spender = enterRunSpend(runId);
    if (spender) await reevaluateCompanyPause(spender.companyId, [spender]);
    // Still open although it has ended: that could not be stored.
    const open = openRuns.get(runId);
    if (open) open.endedAt ??= now();
  }

  /** Enters what is missing of a workspace. Every look at a budget begins with it. */
  function settleSpend(companyId: string): SettledSpend {
    const spenders: BudgetSpender[] = [];
    try {
      for (const runId of runsRepo.listUnposted(companyId)) {
        const spender = enterRunSpend(runId);
        if (spender) spenders.push(spender);
      }
      return { isSettled: true, spenders };
    } catch (err) {
      logger.error('[budgets] what a run cost could not be entered:', err);
      return { isSettled: false, spenders };
    }
  }

  return {
    listPolicies,

    createPolicy(input: CreateBudgetPolicyInput): string {
      const scopeRefId = input.scopeKind === 'company' ? input.companyId : input.scopeRefId.trim();
      if (scopeRefId.length === 0) {
        throw new Error('[budgets] scopeRefId is required');
      }
      const policyId = budgetsRepo.createPolicy({
        companyId: input.companyId,
        scopeKind: input.scopeKind,
        scopeRefId,
        period: input.period ?? 'monthly',
        hardCapUsd: formatUsd(parseUsd(input.hardCapUsd, 'hardCapUsd')),
        warningThresholdPct: normalizeThreshold(input.warningThresholdPct) ?? 80,
        autoPause: input.autoPause ?? false,
        requireApprovalAboveUsd:
          input.requireApprovalAboveUsd === undefined
            ? null
            : normalizeUsdInput(input.requireApprovalAboveUsd, 'requireApprovalAboveUsd'),
        enabled: input.enabled ?? true,
      });
      const policy = budgetsRepo.getPolicyById(policyId);
      if (policy) {
        emit<BudgetPolicyCreatedPayload>(
          'budget.policyCreated',
          policy.companyId,
          operatorId,
          'user',
          {
            budgetPolicyId: policy.id,
            scopeKind: policy.scopeKind,
            scopeRefId: policy.scopeRefId,
            hardCapUsd: Number(policy.hardCapUsd),
            warningThresholdPct: policy.warningThresholdPct,
            requireApprovalAboveUsd: policy.requireApprovalAboveUsd
              ? Number(policy.requireApprovalAboveUsd)
              : null,
            autoPause: policy.autoPause,
          },
        );
        followPolicyChange(policy.companyId);
      }
      return policyId;
    },

    updatePolicy(input: UpdateBudgetPolicyInput): void {
      const before = budgetsRepo.getPolicyById(input.policyId);
      if (!before) {
        throw new Error(`[budgets] policy not found: ${input.policyId}`);
      }
      budgetsRepo.updatePolicy(input.policyId, {
        hardCapUsd:
          input.hardCapUsd === undefined
            ? undefined
            : formatUsd(parseUsd(input.hardCapUsd, 'hardCapUsd')),
        warningThresholdPct: normalizeThreshold(input.warningThresholdPct),
        autoPause: input.autoPause,
        requireApprovalAboveUsd:
          input.requireApprovalAboveUsd === undefined
            ? undefined
            : normalizeUsdInput(input.requireApprovalAboveUsd, 'requireApprovalAboveUsd'),
        enabled: input.enabled,
      });
      const after = budgetsRepo.getPolicyById(input.policyId);
      if (after) {
        emit<BudgetPolicyUpdatedPayload>(
          'budget.policyUpdated',
          after.companyId,
          operatorId,
          'user',
          {
            budgetPolicyId: after.id,
            scopeKind: after.scopeKind,
            scopeRefId: after.scopeRefId,
            hardCapUsd: Number(after.hardCapUsd),
            warningThresholdPct: after.warningThresholdPct,
            requireApprovalAboveUsd: after.requireApprovalAboveUsd
              ? Number(after.requireApprovalAboveUsd)
              : null,
            autoPause: after.autoPause,
          },
        );
        followPolicyChange(after.companyId);
      }
    },

    deletePolicy(policyId: string): void {
      const policy = budgetsRepo.getPolicyById(policyId);
      if (!policy) {
        throw new Error(`[budgets] policy not found: ${policyId}`);
      }
      budgetsRepo.deletePolicy(policyId);
      emit<BudgetPolicyDeletedPayload>(
        'budget.policyDeleted',
        policy.companyId,
        operatorId,
        'user',
        {
          budgetPolicyId: policy.id,
          scopeKind: policy.scopeKind,
          scopeRefId: policy.scopeRefId,
        },
      );
      followPolicyChange(policy.companyId);
    },

    listLedgerEntries(input: ListBudgetLedgerEntriesInput): BudgetLedgerEntry[] {
      return budgetsRepo.listLedgerEntries(input).map(rowToBudgetLedgerEntry);
    },

    getOverview,
    listApprovalItems,
    assertExecutionAllowed,
    isCapReached,
    recordRunSpend,
    trackRun: (runId, spentUsd) => void openRuns.set(runId, { spentUsd, endedAt: null }),
    reevaluateCompanyPause,
  };
}
