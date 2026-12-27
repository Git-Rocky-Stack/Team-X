/**
 * Model calls outside an agent turn, by everything that makes them, through the real
 * budgets. Finding the provider takes a while, and a pause takes longer: what allowed
 * a call before that may no longer hold.
 */
import type { ProviderStreamFn } from '@team-x/provider-router';
import { SYSTEM_AGENT_ROLE_ID } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { createBudgetsRepo } from '../db/repos/budgets.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { generateMeetingMinutes } from '../orchestrator/meeting-minutes.js';

import { createAgenticLoopService } from './agentic-loop-service.js';
import type { AgenticLoopServiceDeps } from './agentic-loop-types.js';
import { createBudgetGovernanceService } from './budget-governance-service.js';
import { createCopilotAnalyzerService } from './copilot-analyzer-service.js';
import type { CopilotAnalyzerServiceDeps } from './copilot-analyzer-types.js';
import { runGovernedCompletion } from './governed-completion.js';
import { type ModelCallGate, createModelCallGate } from './model-call-gate.js';
import { createClassifierCompleteFor } from './palette-classifier.js';

type Route = 'a command' | 'the Copilot' | 'meeting minutes' | 'the palette' | 'a helper';
const ROUTES: Route[] = ['a command', 'the Copilot', 'meeting minutes', 'the palette', 'a helper'];
/** What every one of them can read: minutes, a classification, any text. */
const REPLY = JSON.stringify({ summary: 'Done', actionItems: [] });
const PAUSABLE: Route[] = ['a command', 'the Copilot'];

describe('a model call by', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let employeeId: string;
  let budgets: ReturnType<typeof createBudgetGovernanceService>;
  let gate: ModelCallGate;
  let modelCalls: number;
  let isPaused: boolean;
  /** Finding the provider waits for this. */
  let provider: Promise<void>;
  let isResolving: boolean;
  let stopAll: () => Promise<void>;
  /** What happens while the first call runs, which then asks for another. */
  let duringFirst: (() => Promise<void>) | undefined;
  /** What a call that still runs seems to cost. */
  let estimate: string | null;
  let runsRepo: ReturnType<typeof createRunsRepo>;
  let companiesRepo: ReturnType<typeof createCompaniesRepo>;

  beforeEach(async () => {
    ctx = await makeTestDb();
    companiesRepo = createCompaniesRepo(ctx.db);
    companyId = companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    const employeesRepo = createEmployeesRepo(ctx.db);
    employeeId = employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: SYSTEM_AGENT_ROLE_ID,
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
      isSystem: true,
    });
    runsRepo = createRunsRepo(ctx.db);
    budgets = createBudgetGovernanceService({
      budgetsRepo: createBudgetsRepo(ctx.db),
      employeesRepo,
      runsRepo,
      ticketsRepo: createTicketsRepo(ctx.db),
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: { getProfileForEmployee: () => null },
    });
    gate = createModelCallGate({
      companiesRepo,
      isCapReached: (payer) => budgets.isCapReached(payer),
    });
    modelCalls = 0;
    isPaused = false;
    provider = Promise.resolve();
    isResolving = false;
    stopAll = async () => undefined;
    duringFirst = undefined;
    estimate = null;
  });
  afterEach(() => ctx.close());

  const stream: ProviderStreamFn = async function* () {
    modelCalls += 1;
    yield { delta: REPLY };
    yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
  };
  const resolveProvider = async () => {
    isResolving = true;
    await provider;
    return { providerName: 'p', model: 'm', stream, runtimeProfileId: 'profile-a' };
  };
  const calcCost = () => '1.000000';
  const complete = async () => {
    modelCalls += 1;
    const usage = { promptTokens: 1, completionTokens: 1 };
    const isMore = duringFirst !== undefined;
    await duringFirst?.();
    duringFirst = undefined;
    // The loop goes on after a tool, and the Copilot asks again for what is not a list.
    const text = isMore ? 'Let me look.' : '[]';
    const toolCalls = isMore ? [{ toolCallId: 'c', toolName: 'look', args: {} }] : [];
    // The loop reads the tokens in `usage`, the Copilot beside it.
    return { text, usage, ...usage, costUsd: 1, provider: 'p', model: 'm', toolCalls };
  };
  /** Every call, one that still runs included. */
  const bill = () => ({
    promptTokens: modelCalls,
    completionTokens: modelCalls,
    costUsd: estimate ?? modelCalls.toFixed(6),
  });
  const resolveComplete = async () => {
    await resolveProvider();
    return { complete, provider: 'p', model: 'm', runtimeProfileId: 'profile-a', bill };
  };
  const shared = () => ({
    runsRepo,
    budgetGovernance: budgets,
    gate,
    bus: { emit: vi.fn() },
    orchestrator: { isCompanyPaused: () => isPaused },
    resolveComplete,
    pauseGatePollMs: 1,
    logger: { warn: () => undefined, error: () => undefined },
  });

  /** Settles to why there was no call, or null. */
  function call(route: Route): Promise<string | null> {
    const threadsRepo = createThreadsRepo(ctx.db);
    const employeesRepo = createEmployeesRepo(ctx.db);
    const chair = employeesRepo.getById(employeeId);
    if (!chair) throw new Error('nobody to ask');
    const accounting = { runsRepo, calcCost, recordRunSpend: budgets.recordRunSpend };
    const helper = async () => {
      const resolved = await resolveProvider();
      const input = { companyId, employeeId, resolved, system: '', prompt: 'Go' };
      await runGovernedCompletion({ accounting, gate }, input);
      return null;
    };
    const routes: Record<Route, () => Promise<string | null>> = {
      'a command': async () => {
        const service = createAgenticLoopService({
          ...shared(),
          employeesRepo,
          threadsRepo,
          messagesRepo: createMessagesRepo(ctx.db),
          buildTools: () => [
            {
              name: 'look',
              description: 'Looks.',
              schema: z.object({}),
              execute: async () => 'ok',
            },
          ],
          humanUserId: HUMAN_USER_ID,
        } as unknown as AgenticLoopServiceDeps);
        stopAll = () => service.stopAll();
        const { runId } = await service.start({ companyId, userText: 'Go' });
        await service.waitForRun(runId);
        return service.getRun(runId)?.errorMessage ?? null;
      },
      'the Copilot': async () => {
        const service = createCopilotAnalyzerService({
          ...shared(),
          companiesRepo,
          employeesRepo: { findSystemByRoleId: () => ({ id: employeeId }) },
          copilotInsightsRepo: { listActive: () => [], listStale: () => [], expireStale: () => 0 },
          copilotEventWindow: { snapshot: () => [] },
        } as unknown as CopilotAnalyzerServiceDeps);
        stopAll = () => service.stopAll();
        return (await service.tick(companyId)).errorMessage;
      },
      'meeting minutes': async () => {
        const threadId = threadsRepo.create({ companyId, kind: 'meeting', createdBy: employeeId });
        await generateMeetingMinutes(
          { resolveProvider, runsRepo, calcCost, budgetGovernance: budgets, gate },
          { companyId, threadId, chair, agenda: 'A', attendees: [], transcript: 'T' },
        );
        return null;
      },
      'the palette': async () => {
        const reply = await createClassifierCompleteFor({
          findSystemAgent: () => chair,
          resolveProvider,
          accounting,
          gate,
          logger: { warn: () => undefined },
        })(companyId)({ system: '', user: 'Go' });
        return reply === REPLY ? null : reply;
      },
      'a helper': helper,
    };
    return routes[route]().catch((err: Error) => err.message);
  }

  function hold() {
    let release = (): void => undefined;
    provider = new Promise((resolve) => {
      release = resolve;
    });
    return () => release();
  }
  async function spendSix(budget: { hardCapUsd: string; requireApprovalAboveUsd?: string }) {
    budgets.createPolicy({
      companyId,
      scopeKind: 'company',
      scopeRefId: companyId,
      ...budget,
    });
    const runId = runsRepo.start({ employeeId, provider: 'p', model: 'other' });
    const usage = { promptTokens: 1, completionTokens: 1, latencyMs: 1 };
    runsRepo.finish(runId, { status: 'success', ...usage, costUsd: '6' });
    await budgets.recordRunSpend(runId);
  }
  const useUpBudget = () => spendSix({ hardCapUsd: '5' });
  const archive = async () => companiesRepo.setStatus(companyId, 'archived');
  const openedRuns = () => runsRepo.listByEmployee(employeeId).filter(({ model }) => model === 'm');

  describe.each(ROUTES)('%s', (route) => {
    it('is made, and charged to the runtime profile it goes through', async () => {
      expect(await call(route)).toBeNull();
      expect(modelCalls).toBeGreaterThan(0);
      await vi.waitFor(() => {
        const paid = budgets.listLedgerEntries({ companyId, scopeKind: 'runtime-profile' });
        expect(paid.map(({ scopeRefId }) => scopeRefId)).toEqual(['profile-a']);
      });
    });

    it.each([
      ['the workspace was archived', archive],
      ['its budget was used up', useUpBudget],
      ['the app began to close', async () => gate.close()],
    ])('is not made when %s before its provider was found', async (_what, change) => {
      const release = hold();
      const outcome = call(route);
      await vi.waitFor(() => expect(isResolving).toBe(true));
      await change();
      release();
      expect(await outcome).toEqual(expect.any(String));
      expect(modelCalls).toBe(0);
      expect(openedRuns()).toEqual([]);
    });
  });

  describe.each(PAUSABLE)('%s', (route) => {
    async function whilePaused(change: () => Promise<void>) {
      isPaused = route === 'a command';
      const release = hold();
      const outcome = call(route);
      await vi.waitFor(() => expect(isResolving).toBe(true));
      isPaused = true;
      release();
      await new Promise((resolve) => setTimeout(resolve, 10));
      await change();
      return outcome;
    }

    it('is not made after a pause in which its budget was used up', async () => {
      const outcome = whilePaused(async () => {
        await useUpBudget();
        isPaused = false;
      });
      expect(await outcome).toContain('Budget cap reached');
      expect(modelCalls).toBe(0);
    });

    it('makes another call when nothing keeps it from that', async () => {
      duringFirst = async () => undefined;
      expect(await call(route)).toBeNull();
      expect(modelCalls).toBe(2);
    });

    it('makes no other call once a budget wants to be asked first', async () => {
      duringFirst = () => spendSix({ hardCapUsd: '100', requireApprovalAboveUsd: '5' });
      expect(await call(route)).toMatch(/approv/i);
      expect(modelCalls).toBe(1);
      expect(budgets.listApprovalItems({ companyId, status: 'pending' })).toHaveLength(1);
    });

    it('makes no other call once its own first one has reached the line', async () => {
      budgets.createPolicy({
        companyId,
        scopeKind: 'company',
        scopeRefId: companyId,
        hardCapUsd: '100',
        requireApprovalAboveUsd: '0.5',
      });
      duringFirst = async () => undefined;
      expect(await call(route)).toMatch(/approv/i);
      expect(modelCalls).toBe(1);
      const requests = budgets.listApprovalItems({ companyId, status: 'pending' });
      expect(requests.map(({ payload }) => payload?.currentSpendUsd)).toEqual(['1.000000']);
      expect(budgets.getOverview(companyId).companySpendUsd).toBe('1');
    });

    it('counts only what its finished calls cost', async () => {
      // Until a call ends there is only an estimate, and that can be far too high.
      estimate = '9.000000';
      budgets.createPolicy({
        companyId,
        scopeKind: 'company',
        scopeRefId: companyId,
        hardCapUsd: '5',
      });
      const others: boolean[] = [];
      duringFirst = async () => {
        others.push(
          (await budgets.assertExecutionAllowed({ companyId, executionKind: 'agentic' })).allowed,
        );
        estimate = null;
      };
      expect(await call(route)).toBeNull();
      expect(others).toEqual([true]);
      expect(modelCalls).toBe(2);
    });

    it('goes on counting a failed call when its end could not be stored', async () => {
      budgets.createPolicy({
        companyId,
        scopeKind: 'company',
        scopeRefId: companyId,
        hardCapUsd: '5',
      });
      vi.spyOn(runsRepo, 'finish').mockImplementation(() => {
        throw new Error('disk full');
      });
      duringFirst = async () => {
        estimate = '6.000000';
        throw new Error('the line went dead');
      };
      expect(await call(route)).toContain('the line went dead');
      expect(budgets.isCapReached({ companyId })).toBe(true);
    });

    it('ends when its workspace is archived in a pause', async () => {
      expect(await whilePaused(archive)).toContain('archived');
      expect(modelCalls).toBe(0);
    });

    it('is given up for good when the app closes before its provider was found', async () => {
      const release = hold();
      const outcome = call(route);
      await vi.waitFor(() => expect(isResolving).toBe(true));
      await stopAll();
      const write = vi.spyOn(ctx.raw, 'prepare');
      release();
      expect(await outcome).toEqual(expect.any(String));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(write).not.toHaveBeenCalled();
      expect(modelCalls).toBe(0);
      expect(openedRuns()).toEqual([]);
    });
  });
});
