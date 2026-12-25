/** What a model call outside a turn leaves in the runs and in the budget ledger, however it ends. */

import type { ProviderStreamFn } from '@team-x/provider-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCallPricing, createPriceKnowledge } from '../boot/cost.js';
import { createBudgetsRepo } from '../db/repos/budgets.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { generateMeetingMinutes } from '../orchestrator/meeting-minutes.js';

import { createBudgetGovernanceService } from './budget-governance-service.js';
import { runGovernedCompletion } from './governed-completion.js';

const prices = createPriceKnowledge(() => false);
const calcCost = createCallPricing(prices);
const PAID = { providerName: 'anthropic', model: 'claude-sonnet-4-6' };
const LOCAL = { providerName: 'ollama-local', model: 'llama' };

/** Says `text`, then loses its connection. */
const failsAfter = (text: string): ProviderStreamFn =>
  async function* () {
    if (text) yield { delta: text };
    throw new Error('socket hang up');
  };

describe('the spend of a call that fails', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let employeeId: string;
  let runsRepo: ReturnType<typeof createRunsRepo>;
  let budgetsRepo: ReturnType<typeof createBudgetsRepo>;
  let budgets: ReturnType<typeof createBudgetGovernanceService>;

  beforeEach(async () => {
    ctx = await makeTestDb();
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
    runsRepo = createRunsRepo(ctx.db, prices);
    budgetsRepo = createBudgetsRepo(ctx.db);
    budgets = createBudgetGovernanceService({
      budgetsRepo,
      employeesRepo,
      runsRepo,
      ticketsRepo: createTicketsRepo(ctx.db),
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: { getProfileForEmployee: () => null },
    });
  });
  afterEach(() => ctx.close());

  type Resolved = {
    providerName: string;
    model: string;
    stream: ProviderStreamFn;
    runtimeProfileId?: string | null;
  };

  const gate = { assertOpen: () => undefined };

  const askHelper = (resolved: Resolved) =>
    runGovernedCompletion(
      { gate, accounting: { runsRepo, calcCost, recordRunSpend: budgets.recordRunSpend } },
      { companyId, employeeId, resolved, system: 'S'.repeat(2000), prompt: 'P'.repeat(2000) },
    );

  const askForMinutes = (resolved: Resolved, timeoutMs?: number) => {
    const chair = createEmployeesRepo(ctx.db).getById(employeeId);
    if (!chair) throw new Error('no chair');
    return generateMeetingMinutes(
      {
        resolveProvider: async () => resolved,
        gate,
        runsRepo,
        calcCost,
        budgetGovernance: budgets,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      },
      {
        companyId,
        threadId: createThreadsRepo(ctx.db).create({
          companyId,
          kind: 'meeting',
          createdBy: employeeId,
        }),
        chair,
        agenda: 'Launch',
        attendees: [],
        transcript: 'We talked. '.repeat(400),
      },
    );
  };

  const CALLERS = [
    ['a helper call', askHelper],
    ['meeting minutes', askForMinutes],
  ] as const;

  const onlyRun = () => {
    const [run] = runsRepo.listByEmployee(employeeId);
    if (!run) throw new Error('no run was recorded');
    return run;
  };
  const ledger = () => budgets.listLedgerEntries({ companyId, scopeKind: 'company' });

  it.each(CALLERS)('charges %s to the runtime profile it went through', async (_name, ask) => {
    await expect(
      ask({ ...PAID, runtimeProfileId: 'profile-a', stream: failsAfter('Half an answer. ') }),
    ).rejects.toThrow('socket hang up');
    const [entry] = budgets.listLedgerEntries({ companyId, scopeKind: 'runtime-profile' });
    expect(entry?.scopeRefId).toBe('profile-a');
  });

  it.each(CALLERS)('estimates %s that broke off, and charges the budget', async (_name, ask) => {
    await expect(ask({ ...PAID, stream: failsAfter('Half an answer. ') })).rejects.toThrow(
      'socket hang up',
    );

    const run = onlyRun();
    expect(run).toMatchObject({ status: 'error', completionTokens: 4, costStatus: 'estimated' });
    expect(run.promptTokens).toBeGreaterThan(900);
    expect(Number(run.costUsd)).toBeGreaterThan(0.0027);
    await vi.waitFor(() => expect(ledger()).toHaveLength(1));
    expect(ledger()[0]).toMatchObject({ amountUsd: run.costUsd, costStatus: 'estimated' });
  });

  it.each(CALLERS)('charges nothing for %s that failed before an answer', async (_name, ask) => {
    await expect(ask({ ...PAID, stream: failsAfter('') })).rejects.toThrow('socket hang up');

    expect(onlyRun()).toMatchObject({ promptTokens: 0, costUsd: '0.000000', costStatus: 'known' });
    expect(ledger()).toEqual([]);
  });

  it.each(CALLERS)('knows that %s on this machine is free', async (_name, ask) => {
    await expect(ask({ ...LOCAL, stream: failsAfter('Half') })).rejects.toThrow('socket hang up');

    expect(onlyRun()).toMatchObject({
      completionTokens: 1,
      costUsd: '0.000000',
      costStatus: 'known',
    });
    expect(ledger()).toEqual([]);
  });

  it('charges minutes that ran out of time for what was written', async () => {
    const stream: ProviderStreamFn = async function* ({ signal }) {
      yield { delta: 'Half' };
      await new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    };
    await expect(askForMinutes({ ...PAID, stream }, 5)).rejects.toThrow('minutes call timed out');
    expect(onlyRun()).toMatchObject({ completionTokens: 1, costStatus: 'estimated' });
  });
});
