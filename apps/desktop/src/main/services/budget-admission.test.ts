import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createBudgetsRepo } from '../db/repos/budgets.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createAuthorityRepo } from '../db/repos/extensions.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { createApprovalInboxService } from './approval-inbox-service.js';
import { createBudgetGovernanceService } from './budget-governance-service.js';

const APRIL = new Date(2026, 3, 23, 12).getTime();
const MAY = new Date(2026, 4, 1, 0, 1).getTime();

describe('budget admission and the budget pause', () => {
  let ctx: TestDbHandle;
  let nowMs: number;
  let companyId: string;
  let employeeId: string;
  let paused: Set<string>;
  let retryHeldTurns: ReturnType<typeof vi.fn<() => void>>;
  let emitted: string[];
  let budgetsRepo: ReturnType<typeof createBudgetsRepo>;
  let runsRepo: ReturnType<typeof createRunsRepo>;
  let service: ReturnType<typeof createBudgetGovernanceService>;

  beforeEach(async () => {
    ctx = await makeTestDb();
    nowMs = APRIL;
    paused = new Set();
    emitted = [];
    retryHeldTurns = vi.fn<() => void>();
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Alpha', slug: 'alpha' });
    const employeesRepo = createEmployeesRepo(ctx.db);
    employeeId = employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'ceo',
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
    });
    budgetsRepo = createBudgetsRepo(ctx.db);
    runsRepo = createRunsRepo(ctx.db, {
      isPriceKnown: (_provider, model) => model !== 'new-model',
    });
    service = createBudgetGovernanceService({
      budgetsRepo,
      employeesRepo,
      runsRepo,
      ticketsRepo: createTicketsRepo(ctx.db),
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: { getProfileForEmployee: () => null },
      orchestrator: {
        pauseCompany: async (id) => {
          paused.add(id);
        },
        resumeCompany: (id) => {
          paused.delete(id);
        },
        isPausedForBudget: (id) => paused.has(id),
        retryHeldTurns,
      },
      bus: { emit: (event) => emitted.push(event.type) },
      now: () => nowMs,
    });
  });

  afterEach(() => ctx.close());

  async function spend(costUsd: string, model = 'known-model'): Promise<void> {
    const runId = runsRepo.start({ employeeId, provider: 'openai', model });
    runsRepo.finish(runId, {
      status: 'success',
      promptTokens: 1,
      completionTokens: 1,
      latencyMs: 1,
      costUsd,
    });
    await service.recordRunSpend(runId);
  }

  function createBudget(extra: Partial<Parameters<typeof service.createPolicy>[0]> = {}): string {
    return service.createPolicy({
      companyId,
      scopeKind: 'company',
      scopeRefId: companyId,
      hardCapUsd: '5',
      autoPause: true,
      ...extra,
    });
  }

  const admit = () =>
    service.assertExecutionAllowed({ companyId, employeeId, executionKind: 'agentic' });

  function decide(decision: 'approved' | 'denied'): Promise<void> {
    const [item] = service.listApprovalItems({ companyId, status: 'pending' });
    if (!item) throw new Error('no approval is waiting');
    budgetsRepo.resolveApprovalItem({ itemId: item.id, status: decision });
    return service.reevaluateCompanyPause(companyId);
  }

  it.each([
    ['the cap is raised', (id: string) => service.updatePolicy({ policyId: id, hardCapUsd: '9' })],
    ['auto-pause is off', (id: string) => service.updatePolicy({ policyId: id, autoPause: false })],
    ['it is turned off', (id: string) => service.updatePolicy({ policyId: id, enabled: false })],
    ['it is deleted', (id: string) => service.deletePolicy(id)],
  ])('lifts the pause when %s', async (_change, change) => {
    const policyId = createBudget();
    await spend('6');
    expect(paused.has(companyId)).toBe(true);
    retryHeldTurns.mockClear();

    change(policyId);

    expect(paused.has(companyId)).toBe(false);
    await vi.waitFor(() => expect(retryHeldTurns).toHaveBeenCalled());
  });

  it('pauses when the cap is lowered below what was spent', async () => {
    const policyId = createBudget({ hardCapUsd: '9' });
    await spend('6');
    expect(paused.has(companyId)).toBe(false);

    service.updatePolicy({ policyId, hardCapUsd: '5' });

    expect(paused.has(companyId)).toBe(true);
  });

  it('lifts the pause in a new month', async () => {
    createBudget();
    await spend('6');
    nowMs = MAY;

    await service.reevaluateCompanyPause(companyId);

    expect(paused.has(companyId)).toBe(false);
    expect((await admit()).allowed).toBe(true);
  });

  it('announces a budget pause once, however often work is refused', async () => {
    createBudget();
    await spend('6');
    await admit();
    await admit();
    expect(emitted.filter((type) => type === 'budget.companyPaused')).toHaveLength(1);
  });

  it('lets work go on when spending past the cap is approved', async () => {
    createBudget({ requireApprovalAboveUsd: '2' });
    await spend('6');
    expect((await admit()).approvalItem?.status).toBe('pending');

    await decide('approved');

    expect(paused.has(companyId)).toBe(false);
    expect((await admit()).allowed).toBe(true);
  });

  it('asks again at the cap when the approval was given below it', async () => {
    createBudget({ requireApprovalAboveUsd: '2' });
    await spend('3');
    await decide('approved');
    expect((await admit()).allowed).toBe(true);

    await spend('3');

    expect(await admit()).toMatchObject({ allowed: false, approvalItem: { status: 'pending' } });
  });

  it('asks anew at the cap, where one decision is enough', async () => {
    createBudget({ requireApprovalAboveUsd: '2' });
    await spend('3');
    await spend('3');
    expect(service.listApprovalItems({ companyId, status: 'pending' })).toHaveLength(1);

    await decide('approved');

    expect((await admit()).allowed).toBe(true);
  });

  it('takes no decision on a request whose terms have changed since it was shown', async () => {
    createBudget({ requireApprovalAboveUsd: '2' });
    await spend('3');
    const [shown] = service.listApprovalItems({ companyId, status: 'pending' });
    await spend('3');
    const inbox = createApprovalInboxService({
      budgetsRepo,
      authorityRepo: createAuthorityRepo(ctx.db),
    });
    const approve = (itemId = '') =>
      inbox.reviewItem({
        companyId,
        itemId,
        kind: 'budget-exception',
        decision: 'approved',
        operatorId: 'operator-1',
      });

    await expect(approve(shown?.id)).rejects.toThrow(/out of date.+Decide on the new one/);
    await service.reevaluateCompanyPause(companyId);
    expect(paused.has(companyId)).toBe(true);
    expect((await admit()).allowed).toBe(false);

    const [current] = service.listApprovalItems({ companyId, status: 'pending' });
    expect(current).toMatchObject({
      priority: 'critical',
      payload: { currentSpendUsd: '6.000000' },
    });
    await approve(current?.id);
    await service.reevaluateCompanyPause(companyId);
    expect(paused.has(companyId)).toBe(false);
    expect((await admit()).allowed).toBe(true);
  });

  it('is final at the cap once the budget no longer asks, whatever was approved before', async () => {
    const policyId = createBudget({ requireApprovalAboveUsd: '2' });
    await spend('6');
    await decide('approved');
    expect((await admit()).allowed).toBe(true);

    service.updatePolicy({ policyId, requireApprovalAboveUsd: null });

    expect(paused.has(companyId)).toBe(true);
    expect((await admit()).reason).toMatch(/^Budget cap reached/);
    expect(service.isCapReached({ companyId, employeeId })).toBe(true);
  });

  it('does not ask again after a denial', async () => {
    createBudget({ requireApprovalAboveUsd: '2' });
    await spend('6');
    await decide('denied');

    const refusal = await admit();

    expect(refusal.allowed).toBe(false);
    expect(refusal.reason).toMatch(/^You denied more spending on the workspace budget/);
    expect(service.listApprovalItems({ companyId, status: 'pending' })).toEqual([]);
  });

  it('asks again when the budget is raised after a denial, as the refusal says', async () => {
    const policyId = createBudget({ requireApprovalAboveUsd: '2' });
    await spend('6');
    await decide('denied');

    service.updatePolicy({ policyId, hardCapUsd: '20' });

    expect(await admit()).toMatchObject({ allowed: false, approvalItem: { status: 'pending' } });
    await decide('approved');
    expect((await admit()).allowed).toBe(true);
  });

  it.each(['approved', 'denied'] as const)(
    'asks again at a moved approval line after the old one was %s',
    async (decision) => {
      const policyId = createBudget({ hardCapUsd: '20', requireApprovalAboveUsd: '2' });
      await spend('3');
      await decide(decision);
      service.updatePolicy({ policyId, requireApprovalAboveUsd: '8' });
      expect((await admit()).allowed).toBe(true);

      await spend('6');
      await service.reevaluateCompanyPause(companyId);

      expect(await admit()).toMatchObject({ allowed: false, approvalItem: { status: 'pending' } });
    },
  );

  it('keeps an approval when only the cap above it is raised', async () => {
    const policyId = createBudget({ requireApprovalAboveUsd: '2' });
    await spend('3');
    await decide('approved');

    service.updatePolicy({ policyId, hardCapUsd: '20' });

    expect((await admit()).allowed).toBe(true);
  });

  describe('a helper call', () => {
    const isHeldBack = () => service.isCapReached({ companyId, employeeId });

    it('is held back at a cap, and neither pauses the workspace nor asks', async () => {
      createBudget({ autoPause: false, requireApprovalAboveUsd: '2' });
      await spend('3');
      expect(isHeldBack()).toBe(false);
      await decide('denied');
      await spend('3');
      const asked = service.listApprovalItems({ companyId }).length;

      expect(isHeldBack()).toBe(true);

      expect(paused.has(companyId)).toBe(false);
      expect(service.listApprovalItems({ companyId })).toHaveLength(asked);
    });

    it('goes on when spending past the cap was approved', async () => {
      createBudget({ requireApprovalAboveUsd: '2' });
      await spend('6');
      await decide('approved');
      expect(isHeldBack()).toBe(false);
    });

    it('does not count a budget that is off, or that is for someone else', async () => {
      const policyId = createBudget();
      await spend('6');
      service.updatePolicy({ policyId, enabled: false });
      expect(isHeldBack()).toBe(false);

      createBudget({ scopeKind: 'employee', scopeRefId: employeeId });
      expect(isHeldBack()).toBe(true);
      expect(service.isCapReached({ companyId, employeeId: 'system' })).toBe(false);
    });
  });

  describe('the request that waits', () => {
    const requests = () =>
      service
        .listApprovalItems({ companyId })
        .map(({ status, createdAt }) => ({ status, createdAt }));
    const waiting = () => service.listApprovalItems({ companyId, status: 'pending' });

    it('is a new one in a new month, and approving it is enough', async () => {
      createBudget({ requireApprovalAboveUsd: '2' });
      await spend('6');
      nowMs = MAY;
      await spend('6');
      expect(requests()).toEqual([
        { status: 'pending', createdAt: MAY },
        { status: 'expired', createdAt: APRIL },
      ]);
      expect(paused.has(companyId)).toBe(true);

      await decide('approved');

      expect(paused.has(companyId)).toBe(false);
      expect((await admit()).allowed).toBe(true);
      expect(requests()).toEqual([
        { status: 'approved', createdAt: MAY },
        { status: 'expired', createdAt: APRIL },
      ]);
    });

    it('expires with its month when nothing was spent since', async () => {
      createBudget({ requireApprovalAboveUsd: '2' });
      await spend('6');
      nowMs = MAY;

      await service.reevaluateCompanyPause(companyId);

      expect(requests()).toEqual([{ status: 'expired', createdAt: APRIL }]);
    });

    it('is there as soon as a lowered cap pauses the workspace', async () => {
      const policyId = createBudget({ hardCapUsd: '10', requireApprovalAboveUsd: '2' });
      await spend('6');
      await decide('approved');

      service.updatePolicy({ policyId, hardCapUsd: '5' });

      expect(paused.has(companyId)).toBe(true);
      expect(waiting()).toHaveLength(1);
      expect(waiting()[0]).toMatchObject({ priority: 'critical' });

      await decide('approved');
      expect(paused.has(companyId)).toBe(false);
      expect(waiting()).toEqual([]);
    });

    it('names the budget as it is now, so approving it allows no more than it says', async () => {
      const policyId = createBudget({ requireApprovalAboveUsd: '2' });
      await spend('6');

      service.updatePolicy({ policyId, hardCapUsd: '10', requireApprovalAboveUsd: '3' });

      expect(waiting()).toHaveLength(1);
      expect(waiting()[0]).toMatchObject({
        priority: 'high',
        payload: { hardCapUsd: '10.000000', requireApprovalAboveUsd: '3.000000' },
      });
      await decide('approved');
      service.updatePolicy({ policyId, hardCapUsd: '5' });
      expect(waiting()[0]).toMatchObject({ priority: 'critical' });
    });

    it('is not made for a budget that never asks, nor twice', async () => {
      createBudget();
      createBudget({
        scopeKind: 'employee',
        scopeRefId: employeeId,
        requireApprovalAboveUsd: '2',
      });
      await spend('6');
      await service.reevaluateCompanyPause(companyId);
      await service.reevaluateCompanyPause(companyId);

      expect(waiting().map(({ summary }) => summary)).toEqual([
        "Budget approval required for Iris's budget.",
      ]);
      expect(emitted.filter((type) => type === 'budget.approvalRequested')).toHaveLength(1);
    });

    it.each([
      [
        'raised',
        (id: string) =>
          service.updatePolicy({ policyId: id, requireApprovalAboveUsd: '8', hardCapUsd: '9' }),
      ],
      [
        'without an approval line',
        (id: string) => service.updatePolicy({ policyId: id, requireApprovalAboveUsd: null }),
      ],
      ['off', (id: string) => service.updatePolicy({ policyId: id, enabled: false })],
      ['deleted', (id: string) => service.deletePolicy(id)],
    ])('goes when the budget is %s', async (_state, change) => {
      const policyId = createBudget({ requireApprovalAboveUsd: '2' });
      await spend('6');

      change(policyId);

      expect(requests()).toEqual([{ status: 'expired', createdAt: APRIL }]);
    });

    it('is made again when the budget asks again, for nobody decided the first one', async () => {
      const policyId = createBudget({ requireApprovalAboveUsd: '2' });
      await spend('6');
      service.updatePolicy({ policyId, enabled: false });

      service.updatePolicy({ policyId, enabled: true });

      expect(waiting()).toHaveLength(1);
      expect((await admit()).reason).toMatch(/^Budget approval required/);
    });
  });

  it('names the budget in words, never by id', async () => {
    createBudget({ scopeKind: 'employee', scopeRefId: employeeId });
    await spend('6');

    const { reason } = await admit();

    expect(reason).toBe(
      "Budget cap reached: Iris's budget has used $6.00 of $5.00 this month. Raise it in Autonomy, Budgets to let work go on.",
    );
  });

  it('counts no alert for a budget that is off', async () => {
    const policyId = createBudget();
    await spend('4.5');
    expect(service.getOverview(companyId)).toMatchObject({ warningCount: 1, exceededCount: 0 });
    await spend('1');
    expect(service.getOverview(companyId)).toMatchObject({ warningCount: 0, exceededCount: 1 });

    service.updatePolicy({ policyId, enabled: false });

    expect(service.getOverview(companyId)).toMatchObject({ warningCount: 0, exceededCount: 0 });
  });

  it('shows which runs a budget could not count', async () => {
    createBudget();
    await spend('0', 'new-model');
    await spend('1');

    const overview = service.getOverview(companyId);

    expect(overview.unpricedRunCount).toBe(1);
    expect(overview.policySummaries[0]).toMatchObject({
      currentSpendUsd: '1.000000',
      unpricedRunCount: 1,
      unpricedModels: ['new-model'],
      estimatedRunCount: 0,
    });
    const entries = service.listLedgerEntries({ companyId, scopeKind: 'company' });
    expect(entries.map((entry) => entry.costStatus).sort()).toEqual(['known', 'unknown']);
  });
});
