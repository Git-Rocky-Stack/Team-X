import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCallPricing, createPriceKnowledge } from '../boot/cost.js';
import { createBudgetsRepo } from '../db/repos/budgets.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { companies, employees } from '../db/schema.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { billReportedUsage } from '../orchestrator/turn-bill.js';

import { createApprovalInboxService } from './approval-inbox-service.js';
import type { BudgetOrchestrator } from './budget-admission.js';
import { createBudgetGovernanceService } from './budget-governance-service.js';
import { parseRuntimeResponse } from './runtime-protocol.js';

let ctx: TestDbHandle;

beforeEach(async () => {
  ctx = await makeTestDb();
  ctx.db
    .insert(companies)
    .values({
      id: 'company-1',
      name: 'Alpha',
      slug: 'alpha',
      createdAt: 1,
      settingsJson: '{}',
      icon: null,
      theme: 'dark',
      status: 'running',
    })
    .run();
  ctx.db
    .insert(employees)
    .values({
      id: 'employee-1',
      companyId: 'company-1',
      rolePackId: 'strategia-official',
      roleId: 'ceo',
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
      status: 'idle',
      modelPref: null,
      providerPref: null,
      toolsAllowedJson: '[]',
      toolsDeniedJson: '[]',
      avatar: null,
      isSystem: false,
      createdAt: 1,
    })
    .run();
});

afterEach(() => ctx.close());

describe('budget governance service', () => {
  it('records real run spend, attributes routine scope, and raises thresholds', async () => {
    const budgetsRepo = createBudgetsRepo(ctx.db);
    const runsRepo = createRunsRepo(ctx.db);
    const ticketsRepo = createTicketsRepo(ctx.db);
    const routinesRepo = createRoutinesRepo(ctx.db);
    const threadsRepo = createThreadsRepo(ctx.db);
    const pauseCompany = vi.fn(async () => {
      /* no-op async stub */
    });
    const emit = vi.fn();
    const service = createBudgetGovernanceService({
      budgetsRepo,
      employeesRepo: createEmployeesRepo(ctx.db),
      runsRepo,
      ticketsRepo,
      routinesRepo,
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: {
        getProfileForEmployee: () => null,
      },
      orchestrator: { pauseCompany },
      bus: { emit },
      now: () => new Date('2026-04-23T12:00:00.000Z').getTime(),
    });

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '5',
      warningThresholdPct: 50,
      requireApprovalAboveUsd: '2',
    });

    const routineId = routinesRepo.create({
      companyId: 'company-1',
      name: 'Morning Sweep',
      slug: 'morning-sweep',
      enabled: true,
      triggerKind: 'interval',
      scheduleJson: JSON.stringify({ triggerKind: 'interval', intervalMinutes: 60 }),
      workConfigJson: JSON.stringify({
        title: 'Sweep queue',
        description: '',
        assigneeId: 'employee-1',
        priority: 'medium',
        labels: ['ops'],
      }),
      nextRunAt: 100,
    });
    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'routine',
      scopeRefId: routineId,
      hardCapUsd: '2',
      warningThresholdPct: 50,
      autoPause: true,
    });

    const ticketId = ticketsRepo.create({
      companyId: 'company-1',
      title: 'Sweep queue',
      description: '',
      priority: 'medium',
      assigneeId: 'employee-1',
      reporterId: 'rocky',
      reporterKind: 'user',
      labelsJson: '[]',
    });
    const threadId = threadsRepo.create({
      companyId: 'company-1',
      kind: 'ticket',
      subject: 'Sweep queue',
      createdBy: 'rocky',
    });
    ticketsRepo.setThreadId(ticketId, threadId);
    routinesRepo.createRun({
      companyId: 'company-1',
      routineId,
      status: 'success',
      reason: 'scheduled',
      startedAt: 100,
      finishedAt: 120,
      ticketId,
      message: 'Created ticket',
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'ollama',
      model: 'gemma',
      threadId,
      kind: 'work',
    });
    runsRepo.finish(runId, {
      status: 'success',
      promptTokens: 10,
      completionTokens: 12,
      latencyMs: 200,
      costUsd: '2.500000',
    });

    await service.recordRunSpend(runId);

    const ledger = service.listLedgerEntries({ companyId: 'company-1', limit: 10 });
    expect(ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scopeKind: 'company',
          scopeRefId: 'company-1',
          amountUsd: '2.500000',
        }),
        expect.objectContaining({
          scopeKind: 'routine',
          scopeRefId: routineId,
          amountUsd: '2.500000',
        }),
      ]),
    );

    const overview = service.getOverview('company-1');
    const routineSummary = overview.policySummaries.find(
      (policy) => policy.scopeKind === 'routine',
    );
    expect(overview.companySpendUsd).toBe('2.5');
    expect(overview.pendingApprovalCount).toBe(1);
    expect(routineSummary?.alertLevel).toBe('exceeded');
    expect(pauseCompany).toHaveBeenCalledWith('company-1');
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'budget.approvalRequested' }),
    );
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'budget.companyPaused' }));
  });

  it('blocks new autonomous execution once a policy is already past approval threshold', async () => {
    const budgetsRepo = createBudgetsRepo(ctx.db);
    const runsRepo = createRunsRepo(ctx.db);
    const service = createBudgetGovernanceService({
      budgetsRepo,
      employeesRepo: createEmployeesRepo(ctx.db),
      runsRepo,
      ticketsRepo: createTicketsRepo(ctx.db),
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: {
        getProfileForEmployee: () => null,
      },
      now: () => new Date('2026-04-23T12:00:00.000Z').getTime(),
    });

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '10',
      warningThresholdPct: 50,
      requireApprovalAboveUsd: '1',
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'openai',
      model: 'gpt-5.4',
      kind: 'agentic',
    });
    runsRepo.finish(runId, {
      status: 'success',
      promptTokens: 10,
      completionTokens: 12,
      latencyMs: 200,
      costUsd: '1.500000',
    });
    await service.recordRunSpend(runId);

    const admission = await service.assertExecutionAllowed({
      companyId: 'company-1',
      employeeId: 'employee-1',
      executionKind: 'agentic',
    });

    expect(admission.allowed).toBe(false);
    expect(admission.approvalItem?.status).toBe('pending');
    expect(admission.reason).toMatch(/Budget approval required/i);
  });

  it('allows future execution after the current period budget exception is approved', async () => {
    const budgetsRepo = createBudgetsRepo(ctx.db);
    const runsRepo = createRunsRepo(ctx.db);
    const service = createBudgetGovernanceService({
      budgetsRepo,
      employeesRepo: createEmployeesRepo(ctx.db),
      runsRepo,
      ticketsRepo: createTicketsRepo(ctx.db),
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: {
        getProfileForEmployee: () => null,
      },
      now: () => new Date('2026-04-23T12:00:00.000Z').getTime(),
    });

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '10',
      warningThresholdPct: 50,
      requireApprovalAboveUsd: '1',
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'openai',
      model: 'gpt-5.4',
      kind: 'agentic',
    });
    runsRepo.finish(runId, {
      status: 'success',
      promptTokens: 10,
      completionTokens: 12,
      latencyMs: 200,
      costUsd: '1.500000',
    });
    await service.recordRunSpend(runId);

    const pending = service.listApprovalItems({ companyId: 'company-1', status: 'pending' });
    const pendingItem = pending[0];
    expect(pendingItem).toBeDefined();
    const approvalService = createApprovalInboxService({
      budgetsRepo,
      authorityRepo: {
        getRequestById: () => null,
        listRequestsByCompany: () => [],
        reviewRequest: () => {
          /* no-op stub */
        },
        createGrant: () => '',
      } as never,
    });
    await approvalService.reviewItem({
      companyId: 'company-1',
      itemId: pendingItem?.id ?? '',
      kind: 'budget-exception',
      decision: 'approved',
      rationale: 'Keep running this month.',
      operatorId: 'operator-1',
    });

    const admission = await service.assertExecutionAllowed({
      companyId: 'company-1',
      employeeId: 'employee-1',
      executionKind: 'agentic',
    });

    expect(admission.allowed).toBe(true);
    expect(admission.approvalItem?.status).toBe('approved');
    expect(admission.approvalItem?.latestDecision?.rationale).toBe('Keep running this month.');
  });
});

// ---------------------------------------------------------------------------
// H8 — cost-ledger write on cancel/stop/timeout (audit 2026-05-07)
//
// Audit complaint: "Cancelled runs skip cost ledger. Budget reconciliation
// has a blind spot on stop/timeout branches." — `budget-governance-service.ts:625`.
//
// Pre-fix behavior: `recordRunSpend` early-exited when `run.status === 'cancelled'`
// AND the agentic-loop-service.ts:544 call site short-circuited with a
// `runStatus !== 'cancelled'` filter. Cancelled runs that had accumulated real
// cost via `state.costUsd += step.telemetry.costUsd` were written to
// `runs.costUsd` but never landed in `budget_ledger`, so
// `SUM(runs.costUsd) ≠ SUM(budget_ledger.amountUsd)` for any company that
// hit the stop button mid-loop.
//
// Post-fix: `recordRunSpend` skips only `running` (mid-flight, not yet
// finalized). The existing `amountUsd <= 0` guard handles legitimate
// zero-cost cancels without spurious ledger entries. The agentic-loop-service
// call-site filter is also removed so the function — not the caller — owns
// the "is this run recordable?" decision.
// ---------------------------------------------------------------------------

describe('budget governance service — H8 audit (2026-05-07): cancelled & error runs land in ledger', () => {
  function buildService() {
    const budgetsRepo = createBudgetsRepo(ctx.db);
    const runsRepo = createRunsRepo(ctx.db);
    const pauseCompany = vi.fn(async () => {
      /* no-op async stub */
    });
    const emit = vi.fn();
    const service = createBudgetGovernanceService({
      budgetsRepo,
      employeesRepo: createEmployeesRepo(ctx.db),
      runsRepo,
      ticketsRepo: createTicketsRepo(ctx.db),
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: {
        getProfileForEmployee: () => null,
      },
      orchestrator: { pauseCompany },
      bus: { emit },
      now: () => new Date('2026-04-23T12:00:00.000Z').getTime(),
    });
    return { service, runsRepo, pauseCompany, emit };
  }

  it('records a cancelled run with non-zero cost into the ledger (audit-quoted regression)', async () => {
    // The audit's literal scenario: an agentic run accumulates real token
    // cost across multiple iterations, the user fires stop mid-loop, the
    // runs row is finalized with status='cancelled' and costUsd='1.500000'.
    // Pre-H8 the ledger silently skipped this entry; post-H8 it lands.
    const { service, runsRepo } = buildService();

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '10',
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      kind: 'agentic',
    });
    runsRepo.finish(runId, {
      status: 'cancelled',
      promptTokens: 800,
      completionTokens: 400,
      latencyMs: 4_200,
      costUsd: '1.500000',
      error: 'Run canceled by user',
    });

    await service.recordRunSpend(runId);

    const ledger = service.listLedgerEntries({ companyId: 'company-1', limit: 10 });
    expect(ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scopeKind: 'company',
          scopeRefId: 'company-1',
          runId,
          amountUsd: '1.500000',
        }),
        expect.objectContaining({
          scopeKind: 'employee',
          scopeRefId: 'employee-1',
          runId,
          amountUsd: '1.500000',
        }),
      ]),
    );

    const overview = service.getOverview('company-1');
    expect(overview.companySpendUsd).toBe('1.5');
  });

  it('reaches the cap with a runtime that reports its cost, and only then', async () => {
    const { service } = buildService();
    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '10',
    });
    const prices = createPriceKnowledge(() => false);
    const calcCost = createCallPricing(prices);
    const runsRepo = createRunsRepo(ctx.db, prices);
    const model = { calcCost, provider: 'runtime:codex', model: 'codex-main' };
    const work = async (usage: object) => {
      const answer = JSON.stringify({ text: 'done', usage });
      const bill = billReportedUsage(model, parseRuntimeResponse(answer, 'go').usage);
      const runId = runsRepo.start({ employeeId: 'employee-1', kind: 'agentic', ...model });
      runsRepo.finish(runId, { status: 'success', latencyMs: 1, ...bill });
      await service.recordRunSpend(runId);
      return service.getOverview('company-1').policySummaries[0];
    };
    const tokens = { promptTokens: 9, completionTokens: 5 };

    expect(await work(tokens)).toMatchObject({ alertLevel: 'ok', unpricedRunCount: 1 });
    expect(await work({ ...tokens, costUsd: 10 })).toMatchObject({
      alertLevel: 'exceeded',
      unpricedRunCount: 1,
    });
  });

  it('does not write a ledger entry for a cancelled run with zero cost (amountUsd guard)', async () => {
    // Stop fired before any tokens streamed (e.g., user cancelled during
    // admission control). costUsd === 0; the existing `amountUsd <= 0`
    // short-circuit prevents a spurious ledger entry. Without this guard the
    // H8 fix would flood the ledger with no-op rows for every aborted attempt.
    const { service, runsRepo } = buildService();

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '10',
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'ollama',
      model: 'gemma',
      kind: 'agentic',
    });
    runsRepo.finish(runId, {
      status: 'cancelled',
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: 50,
      costUsd: '0',
      error: 'Run canceled by user',
    });

    await service.recordRunSpend(runId);

    const ledger = service.listLedgerEntries({ companyId: 'company-1', limit: 10 });
    expect(ledger).toEqual([]);
    expect(service.getOverview('company-1').companySpendUsd).toBe('0');
  });

  it('records an error run with non-zero cost into the ledger (timeout/transient-exhausted regression pin)', async () => {
    // The audit's "stop/timeout branches" — a run that accumulated cost,
    // then errored (provider timeout, idle-timeout, transient exhaustion,
    // generic error). The recordRunSpend function never blocked `error`;
    // this test pins that behavior so any future regression to the status
    // filter trips here.
    const { service, runsRepo } = buildService();

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '10',
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'openai',
      model: 'gpt-5.4',
      kind: 'agentic',
    });
    runsRepo.finish(runId, {
      status: 'error',
      promptTokens: 600,
      completionTokens: 200,
      latencyMs: 30_000,
      costUsd: '0.750000',
      error: 'provider stream timed out',
    });

    await service.recordRunSpend(runId);

    const ledger = service.listLedgerEntries({ companyId: 'company-1', limit: 10 });
    expect(ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scopeKind: 'company',
          runId,
          amountUsd: '0.750000',
        }),
      ]),
    );
  });

  it('still skips in-flight (running) runs', async () => {
    // The runs.costUsd field is not yet final until the orchestrator writes
    // the terminal status. Recording mid-flight would risk double-counting
    // when the run later finalizes via `runsRepo.finish()` and `recordRunSpend`
    // fires again from the orchestrator. Mid-flight skip preserved post-H8.
    const { service, runsRepo } = buildService();

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '10',
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      kind: 'agentic',
    });
    // Note: no finish() — status remains 'running'.

    await service.recordRunSpend(runId);

    const ledger = service.listLedgerEntries({ companyId: 'company-1', limit: 10 });
    expect(ledger).toEqual([]);
  });

  it('cancelled-run cost still raises threshold alerts and approval gates', async () => {
    // A cancelled run that lands in the ledger participates in the same
    // `evaluatePolicyThresholds` loop as a successful one — warning, approval,
    // hard-cap, and autoPause fire on the recorded amount. This test pins
    // the post-record reconciliation flow so the audit's "blind spot" is
    // closed end-to-end (runs row → ledger → thresholds → alerts).
    const { service, runsRepo, pauseCompany, emit } = buildService();

    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '5',
      warningThresholdPct: 50,
      requireApprovalAboveUsd: '2',
      autoPause: true,
    });

    const runId = runsRepo.start({
      employeeId: 'employee-1',
      provider: 'anthropic',
      model: 'claude-opus-4-6',
      kind: 'agentic',
    });
    runsRepo.finish(runId, {
      status: 'cancelled',
      promptTokens: 5_000,
      completionTokens: 1_200,
      latencyMs: 12_000,
      costUsd: '5.500000',
      error: 'Run canceled by user',
    });

    await service.recordRunSpend(runId);

    expect(pauseCompany).toHaveBeenCalledWith('company-1');
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'budget.warning' }));
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'budget.exceeded' }));
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'budget.approvalRequested' }),
    );
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'budget.companyPaused' }));
  });
});

describe('a run whose cost could not be entered', () => {
  const CAP = { companyId: 'company-1', scopeKind: 'employee', scopeRefId: 'employee-1' } as const;
  const payer = { companyId: 'company-1', employeeId: 'employee-1' };
  let runsRepo: ReturnType<typeof createRunsRepo>;
  let service: ReturnType<typeof build>;

  const build = (
    orchestrator?: BudgetOrchestrator,
    bus?: { emit(event: { type: string; payload: unknown }): void },
    now?: () => number,
  ) =>
    createBudgetGovernanceService({
      now,
      orchestrator,
      bus,
      budgetsRepo: createBudgetsRepo(ctx.db),
      employeesRepo: createEmployeesRepo(ctx.db),
      runsRepo,
      ticketsRepo: createTicketsRepo(ctx.db),
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: { getProfileForEmployee: () => null },
    });
  const breakLedger = () =>
    ctx.raw.run(`CREATE TRIGGER broken BEFORE INSERT ON budget_ledger_entries
      WHEN NEW.scope_kind = 'employee' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  const repairLedger = () => ctx.raw.run('DROP TRIGGER broken');
  function finishRun(costUsd = '1.000000', employeeId = 'employee-1'): string {
    const runId = runsRepo.start({ employeeId, provider: 'p', model: 'm' });
    runsRepo.finish(runId, {
      status: 'success',
      promptTokens: 1,
      completionTokens: 1,
      latencyMs: 1,
      costUsd,
    });
    return runId;
  }
  const spent = () =>
    Object.fromEntries(
      service
        .listLedgerEntries({ companyId: 'company-1' })
        .map(({ scopeKind, amountUsd }) => [scopeKind, Number(amountUsd)]),
    );
  const admit = () => service.assertExecutionAllowed({ ...payer, executionKind: 'agentic' });

  beforeEach(() => {
    runsRepo = createRunsRepo(ctx.db);
    service = build();
  });

  it('is entered in every budget or in none', async () => {
    breakLedger();
    await expect(service.recordRunSpend(finishRun())).rejects.toThrow('disk full');
    expect(spent()).toEqual({});
  });

  it('is entered before anything else may start', async () => {
    service.createPolicy({ ...CAP, hardCapUsd: '1' });
    breakLedger();
    await expect(service.recordRunSpend(finishRun())).rejects.toThrow('disk full');
    repairLedger();

    expect(await admit()).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('Budget cap reached'),
    });
    expect(service.isCapReached(payer)).toBe(true);
    expect(spent()).toEqual({ company: 1, employee: 1 });
  });

  it('counts while it still runs, and once when it has ended', async () => {
    service.createPolicy({ ...CAP, hardCapUsd: '100', requireApprovalAboveUsd: '5' });
    const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
    let costUsd = 4;
    service.trackRun(runId, () => costUsd);
    expect(await admit()).toMatchObject({ allowed: true });
    costUsd = 6;
    expect(await admit()).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('$6.00 of $100.00'),
    });
    // It is nobody else's cost.
    const other = { companyId: 'company-1', employeeId: 'employee-2' };
    expect(await service.assertExecutionAllowed({ ...other, executionKind: 'agentic' })).toEqual(
      expect.objectContaining({ allowed: true }),
    );
    // Another look at the budgets leaves the request that is waiting for an answer.
    await service.reevaluateCompanyPause('company-1');
    const requests = () => service.listApprovalItems({ companyId: 'company-1', status: 'pending' });
    expect(requests()).toHaveLength(1);

    const usage = { promptTokens: 1, completionTokens: 1, latencyMs: 1 };
    runsRepo.finish(runId, { status: 'success', ...usage, costUsd: '6' });
    await service.recordRunSpend(runId);
    expect(await admit()).toMatchObject({ reason: expect.stringContaining('$6.00 of $100.00') });
    expect(requests()).toHaveLength(1);
    expect(spent()).toEqual({ company: 6, employee: 6 });
  });

  it('counts for everybody whose work the same budget pays for', async () => {
    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '5',
    });
    for (const usd of [3, 2]) {
      const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
      service.trackRun(runId, () => usd);
    }
    const other = { companyId: 'company-1', employeeId: 'employee-2' };
    expect(await service.assertExecutionAllowed({ ...other, executionKind: 'agentic' })).toEqual(
      expect.objectContaining({ allowed: false }),
    );
    expect(service.isCapReached(other)).toBe(true);
    // The overview shows what is entered.
    expect(service.getOverview('company-1').companySpendUsd).toBe('0');
  });

  describe('that others have asked about while it ran', () => {
    const LINE = { ...CAP, hardCapUsd: '100', requireApprovalAboveUsd: '5' };
    let isPaused: boolean;

    beforeEach(() => {
      isPaused = false;
      service = build({
        pauseCompany: async () => {
          isPaused = true;
        },
        resumeCompany: () => {
          isPaused = false;
        },
        isPausedForBudget: () => isPaused,
      });
    });

    const requests = () => service.listApprovalItems({ companyId: 'company-1', status: 'pending' });
    /** Costs $6 as far as anybody can tell. */
    function begin(): string {
      const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
      service.trackRun(runId, () => 6);
      return runId;
    }
    async function end(runId: string, costUsd: string): Promise<void> {
      const usage = { promptTokens: 1, completionTokens: 1, latencyMs: 1 };
      runsRepo.finish(runId, { status: 'success', ...usage, costUsd });
      await service.recordRunSpend(runId);
    }
    function decide(status: 'approved' | 'denied'): void {
      const [request] = requests();
      if (!request) throw new Error('nobody was asked');
      createBudgetsRepo(ctx.db).resolveApprovalItem({ itemId: request.id, status });
    }

    it.each(['1', '0'])('leaves no pause behind when it cost $%s', async (costUsd) => {
      service.createPolicy({ ...CAP, hardCapUsd: '5', autoPause: true });
      const runId = begin();
      expect(await admit()).toMatchObject({ allowed: false });
      expect(isPaused).toBe(true);
      await end(runId, costUsd);
      expect(isPaused).toBe(false);
    });

    it.each(['1', '0'])('leaves no request behind when it cost $%s', async (costUsd) => {
      service.createPolicy(LINE);
      const runId = begin();
      await admit();
      expect(requests()).toHaveLength(1);
      await end(runId, costUsd);
      expect(requests()).toEqual([]);
    });

    it.each(['approved', 'denied'] as const)('asks no second time once that is %s', async (is) => {
      service.createPolicy(LINE);
      const runId = begin();
      await admit();
      decide(is);
      await end(runId, '6');
      expect(requests()).toEqual([]);
      expect((await admit()).allowed).toBe(is === 'approved');
    });

    it.each([
      ['its own cost reaches', '6', 'employee-2'],
      ['the cost of an open run has reached', '1', null],
    ])('is asked about by who ends only for a line that %s', async (_line, costUsd, asker) => {
      const [asking] = ctx.db.select().from(employees).all();
      if (!asking) throw new Error('nobody works here');
      ctx.db
        .insert(employees)
        .values({ ...asking, id: 'employee-2', name: 'Omar' })
        .run();
      service.createPolicy(LINE);
      service.createPolicy({ ...LINE, scopeKind: 'company', scopeRefId: 'company-1' });
      begin();
      const other = runsRepo.start({ employeeId: 'employee-2', provider: 'p', model: 'm' });
      await end(other, costUsd);
      const asked = requests().map(({ payload, requestedByEmployeeId }) => [
        payload?.scopeKind,
        requestedByEmployeeId,
      ]);
      expect(Object.fromEntries(asked)).toEqual({ employee: null, company: asker });
    });

    it('asks again when it reached the cap after its line was approved', async () => {
      service.createPolicy({ ...LINE, hardCapUsd: '10' });
      const runId = begin();
      await admit();
      decide('approved');
      await end(runId, '12');
      expect(requests()).toMatchObject([
        { requestedByEmployeeId: 'employee-1', payload: { currentSpendUsd: '12.000000' } },
      ]);
    });
  });

  it('counts the same to the cent once it is entered', async () => {
    // 0.1 and 0.7 make 0.7999999999999999.
    service.createPolicy({ ...CAP, hardCapUsd: '100', requireApprovalAboveUsd: '0.8' });
    await service.recordRunSpend(finishRun('0.1'));
    const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
    service.trackRun(runId, () => 0.7);
    const asked = (await admit()).approvalItem?.id;
    expect(asked).toEqual(expect.any(String));
    const usage = { promptTokens: 1, completionTokens: 1, latencyMs: 1 };
    runsRepo.finish(runId, { status: 'success', ...usage, costUsd: '0.7' });
    await service.recordRunSpend(runId);
    expect(await admit()).toMatchObject({ allowed: false, approvalItem: { id: asked } });
  });

  it('counts parts of a cent in several open runs the way they are entered', async () => {
    service.createPolicy({ ...CAP, hardCapUsd: '100', requireApprovalAboveUsd: '0.000001' });
    for (const usd of [0.0000004, 0.0000004]) {
      const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
      service.trackRun(runId, () => usd);
    }
    expect(await admit()).toMatchObject({ allowed: true });
  });

  it('shows a warning at exactly its line', async () => {
    // 80% of 1.1 makes 0.8800000000000001.
    service.createPolicy({ ...CAP, hardCapUsd: '1.1', warningThresholdPct: 80 });
    await service.recordRunSpend(finishRun('0.88'));
    const [policy] = service.getOverview('company-1').policySummaries;
    expect(policy?.alertLevel).toBe('warning');
  });

  it('warns once when it began exactly at the line', async () => {
    const warnings: number[] = [];
    service = build(undefined, {
      emit: ({ type, payload }) => {
        if (type !== 'budget.warning') return;
        warnings.push((payload as { currentSpendUsd: number }).currentSpendUsd);
      },
    });
    service.createPolicy({ ...CAP, hardCapUsd: '1', warningThresholdPct: 10 });
    await service.recordRunSpend(finishRun('0.1'));
    // 0.3 less 0.2 makes 0.09999999999999998.
    await service.recordRunSpend(finishRun('0.2'));
    expect(warnings).toEqual([0.1]);
  });

  it('is told apart from another one that is entered with it', async () => {
    const told: Array<[string, number]> = [];
    service = build(undefined, {
      emit: ({ type, payload }) => {
        const { currentSpendUsd } = payload as { currentSpendUsd: number };
        if (type === 'budget.warning' || type === 'budget.exceeded') {
          told.push([type, currentSpendUsd]);
        }
      },
    });
    const [iris] = ctx.db.select().from(employees).all();
    if (!iris) throw new Error('nobody works here');
    ctx.db
      .insert(employees)
      .values({ ...iris, id: 'employee-2', name: 'Omar' })
      .run();
    const omar = { ...CAP, scopeRefId: 'employee-2', requireApprovalAboveUsd: '1' };
    service.createPolicy({ ...omar, hardCapUsd: '100' });
    service.createPolicy({ ...CAP, hardCapUsd: '15', warningThresholdPct: 60 });
    await service.recordRunSpend(finishRun('6'));
    // Together they pass both lines, and neither does alone when both are counted before it.
    finishRun('5');
    finishRun('5');
    finishRun('2', 'employee-2');
    await service.reevaluateCompanyPause('company-1');
    expect(told).toEqual([
      ['budget.warning', 11],
      ['budget.exceeded', 16],
    ]);
    const requests = service.listApprovalItems({ companyId: 'company-1', status: 'pending' });
    expect(requests.map((request) => request.requestedByEmployeeId)).toEqual(['employee-2']);
  });

  it.each([-3, Number.NaN])('takes nothing off a budget when it cost %s', async (costUsd) => {
    service.createPolicy({ ...CAP, hardCapUsd: '5' });
    await service.recordRunSpend(finishRun('5'));
    const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
    service.trackRun(runId, () => costUsd);
    expect(await admit()).toMatchObject({ allowed: false });
    expect(service.isCapReached(payer)).toBe(true);
  });

  it('shows no warning for a tiny budget before anything is spent', () => {
    service.createPolicy({ ...CAP, hardCapUsd: '0.000001', warningThresholdPct: 10 });
    const [policy] = service.getOverview('company-1').policySummaries;
    expect(policy).toMatchObject({ alertLevel: 'ok', warningSpendUsd: '0.000001' });
  });

  it('is asked about for whoever it belongs to when another one is entered after it', async () => {
    const [iris] = ctx.db.select().from(employees).all();
    if (!iris) throw new Error('nobody works here');
    ctx.db
      .insert(employees)
      .values({ ...iris, id: 'employee-2', name: 'Omar' })
      .run();
    const line = { hardCapUsd: '100', requireApprovalAboveUsd: '1' };
    service.createPolicy({ ...CAP, ...line });
    service.createPolicy({ ...CAP, ...line, scopeRefId: 'employee-2' });
    const runId = finishRun('2');
    finishRun('2', 'employee-2');
    await service.recordRunSpend(runId);
    const requests = service.listApprovalItems({ companyId: 'company-1', status: 'pending' });
    const asked = requests.map(({ payload, requestedByEmployeeId }) => [
      payload?.scopeRefId,
      requestedByEmployeeId,
    ]);
    expect(Object.fromEntries(asked)).toEqual({
      'employee-1': 'employee-1',
      'employee-2': 'employee-2',
    });
  });

  it.each([
    ['0', 'unknown'],
    ['1', 'known'],
  ])('asks for whoever reached a shared line, after a cost of $%s', async (first, costStatus) => {
    const [iris] = ctx.db.select().from(employees).all();
    if (!iris) throw new Error('nobody works here');
    for (const id of ['employee-2', 'employee-3']) {
      ctx.db
        .insert(employees)
        .values({ ...iris, id, name: id })
        .run();
    }
    service.createPolicy({
      companyId: 'company-1',
      scopeKind: 'company',
      scopeRefId: 'company-1',
      hardCapUsd: '100',
      requireApprovalAboveUsd: '5',
    });
    const runId = finishRun(first);
    ctx.raw.run(`UPDATE runs SET cost_status = '${costStatus}' WHERE id = '${runId}'`);
    finishRun('4.5', 'employee-2');
    finishRun('1', 'employee-3');
    await service.recordRunSpend(runId);
    const requests = service.listApprovalItems({ companyId: 'company-1', status: 'pending' });
    expect(requests.map(({ requestedByEmployeeId }) => requestedByEmployeeId)).toEqual([
      first === '1' ? 'employee-2' : 'employee-3',
    ]);
  });

  it('counts in the month it ended in, also when that could not be stored', async () => {
    let today = new Date(2026, 0, 31, 12).getTime();
    service = build(undefined, undefined, () => today);
    service.createPolicy({ ...CAP, hardCapUsd: '5' });
    const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
    service.trackRun(runId, () => 6);
    await service.recordRunSpend(runId);
    expect(service.isCapReached(payer)).toBe(true);
    today = new Date(2026, 1, 1, 12).getTime();
    expect(service.isCapReached(payer)).toBe(false);
    // One that still runs will end in this month.
    const other = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
    service.trackRun(other, () => 6);
    today = new Date(2026, 2, 1, 12).getTime();
    expect(service.isCapReached(payer)).toBe(true);
  });

  it('goes on counting when its end could not be stored', async () => {
    service.createPolicy({ ...CAP, hardCapUsd: '5' });
    const runId = runsRepo.start({ employeeId: 'employee-1', provider: 'p', model: 'm' });
    service.trackRun(runId, () => 6);
    await service.recordRunSpend(runId);
    expect(await admit()).toMatchObject({ allowed: false });
    expect(service.isCapReached(payer)).toBe(true);
  });

  it('is entered at the next start of the app', async () => {
    finishRun();
    service = build();
    await service.reevaluateCompanyPause('company-1');
    expect(spent()).toEqual({ company: 1, employee: 1 });
  });

  it('holds work back that has a budget for as long as it cannot be entered', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    breakLedger();
    finishRun();
    expect(await admit()).toMatchObject({ allowed: true });
    expect(service.isCapReached(payer)).toBe(false);

    service.createPolicy({ ...CAP, hardCapUsd: '100' });
    expect(await admit()).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('could not save what an earlier run cost'),
    });
    expect(service.isCapReached(payer)).toBe(true);
    expect(error).toHaveBeenCalled();

    repairLedger();
    expect(await admit()).toMatchObject({ allowed: true });
    expect(service.isCapReached(payer)).toBe(false);
  });

  it('is entered once, however often that is asked', async () => {
    const runId = finishRun();
    await service.recordRunSpend(runId);
    await service.recordRunSpend(runId);
    await admit();
    expect(service.listLedgerEntries({ companyId: 'company-1' })).toHaveLength(2);
  });

  it('counts in the month it ended in, also when it is entered later', async () => {
    const runId = finishRun();
    ctx.raw.run(`UPDATE runs SET ended_at = 1000 WHERE id = '${runId}'`);
    await admit();
    expect(service.listLedgerEntries({ companyId: 'company-1' })[0]?.occurredAt).toBe(1000);
    expect(service.getOverview('company-1').companySpendUsd).toBe('0');
  });

  it('is not entered again when an older version of the app has entered it', async () => {
    const runId = finishRun();
    ctx.raw.run('DELETE FROM run_bills');
    await service.recordRunSpend(runId);
    await service.recordRunSpend(runId);
    expect(service.listLedgerEntries({ companyId: 'company-1' })).toHaveLength(2);
  });
});
