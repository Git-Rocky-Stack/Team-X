import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createBudgetsRepo } from '../db/repos/budgets.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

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

  it('brings a waiting approval up to date at the cap, so one decision is enough', async () => {
    createBudget({ requireApprovalAboveUsd: '2' });
    await spend('3');
    await spend('3');
    expect(service.listApprovalItems({ companyId, status: 'pending' })).toHaveLength(1);

    await decide('approved');

    expect((await admit()).allowed).toBe(true);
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

  it('names the budget in words, never by id', async () => {
    createBudget({ scopeKind: 'employee', scopeRefId: employeeId });
    await spend('6');

    const { reason } = await admit();

    expect(reason).toBe(
      "Budget cap reached: Iris's budget has used $6.00 of $5.00 this month. Raise it in Autonomy, Budgets to let work go on.",
    );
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
