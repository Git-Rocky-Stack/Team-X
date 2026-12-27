/** What a planner run costs: its own model calls, and the ones its tools make. */

import type { ProviderStreamFn } from '@team-x/provider-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { createAuditRepo } from '../db/repos/audit.js';
import { createBudgetsRepo } from '../db/repos/budgets.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createCopilotInsightsRepo } from '../db/repos/copilot-insights.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMeetingsRepo } from '../db/repos/meetings.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createPendingDelegationsRepo } from '../db/repos/pending-delegations.js';
import { createProjectsRepo } from '../db/repos/projects.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createSettingsRepo } from '../db/repos/settings.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createVaultRepo } from '../db/repos/vault.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createEventBus } from '../orchestrator/event-bus.js';
import { createBudgetGovernanceService } from '../services/budget-governance-service.js';
import { createModelCallGate } from '../services/model-call-gate.js';

import { type AgenticLoopDeps, bootAgenticLoop } from './agentic-loop.js';
import { runtime } from './runtime-state.js';

vi.mock('../services/providers.js', () => ({
  getProvidersService: () => ({ get: () => null }),
}));

const usage = (costUsd: number) => ({ promptTokens: 100, completionTokens: 10, costUsd });

describe('the cost of a planner run', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let iris: string;
  let ticketId: string;
  let runsRepo: ReturnType<typeof createRunsRepo>;
  let budgets: ReturnType<typeof createBudgetGovernanceService>;
  let deps: Omit<AgenticLoopDeps, 'resolveProvider'>;
  /** Who was asked: the loop, or the reviewer inside its tool. */
  let asked: string[];

  beforeEach(async () => {
    ctx = await makeTestDb();
    asked = [];
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Alpha', slug: 'alpha' });
    const employeesRepo = createEmployeesRepo(ctx.db);
    iris = employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'ceo',
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
    });
    const ticketsRepo = createTicketsRepo(ctx.db);
    ticketId = ticketsRepo.create({
      companyId,
      title: 'Report',
      assigneeId: iris,
      reporterId: HUMAN_USER_ID,
    });
    ticketsRepo.close(ticketId);
    runsRepo = createRunsRepo(ctx.db);
    budgets = createBudgetGovernanceService({
      budgetsRepo: createBudgetsRepo(ctx.db),
      employeesRepo,
      runsRepo,
      ticketsRepo,
      routinesRepo: createRoutinesRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: { getProfileForEmployee: () => null },
    });
    deps = {
      employeesRepo,
      ticketsRepo,
      runsRepo,
      threadsRepo: createThreadsRepo(ctx.db),
      messagesRepo: createMessagesRepo(ctx.db),
      projectsRepo: createProjectsRepo(ctx.db),
      meetingsRepo: createMeetingsRepo(ctx.db),
      vaultRepo: createVaultRepo(ctx.db),
      auditRepo: createAuditRepo(ctx.db),
      copilotInsightsRepo: createCopilotInsightsRepo(ctx.db),
      settingsRepo: createSettingsRepo(ctx.db),
      pendingDelegationsRepo: createPendingDelegationsRepo(ctx.db),
      budgetGovernanceService: budgets,
      modelCallGate: createModelCallGate({
        companiesRepo: createCompaniesRepo(ctx.db),
        isCapReached: (payer) => budgets.isCapReached(payer),
      }),
      bus: createEventBus({ repo: createEventsRepo(ctx.db) }),
      testMode: false,
      roleLoader: { getSpec: () => null } as unknown as AgenticLoopDeps['roleLoader'],
      enhancedAiService: null,
    };
  });
  afterEach(() => {
    runtime.agenticLoopServiceInstance = null;
    ctx.close();
  });

  /** The loop rejects the ticket and then answers; the review tool asks for a summary between. */
  const rejects: ProviderStreamFn = async function* ({ system }) {
    if (system.includes('Reviewer')) {
      asked.push('reviewer');
      yield { delta: 'Too thin.' };
      yield { done: true, usage: usage(0.25) };
      return;
    }
    asked.push('loop');
    if (asked.length === 1) {
      const args = { ticketId, action: 'reject' };
      yield { toolCall: { toolCallId: 'c1', toolName: 'review_deliverable', args } };
      yield { done: true, usage: usage(0.1) };
      return;
    }
    yield { delta: 'I sent it back.' };
    yield { done: true, usage: usage(0.05) };
  };

  async function start(stream: ProviderStreamFn) {
    const service = bootAgenticLoop({
      ...deps,
      resolveProvider: async () => ({
        providerName: 'openrouter',
        model: 'claude-sonnet-4-6',
        stream,
      }),
    });
    const { runId } = await service.start({ companyId, userText: 'Review it', employeeId: iris });
    const isOver = () =>
      vi.waitFor(() => expect(runsRepo.getById(runId)?.status).not.toBe('running'));
    return { service, runId, isOver };
  }

  it('includes what its tools ask a model, once', async () => {
    const { runId, isOver } = await start(rejects);
    await isOver();

    expect(asked).toEqual(['loop', 'reviewer', 'loop']);
    const runs = runsRepo.listByEmployee(iris);
    expect(runs.find(({ id }) => id === runId)?.costUsd).toBe('0.150000');
    expect(runs.filter(({ id }) => id !== runId)).toMatchObject([
      { costUsd: '0.250000', model: 'claude-sonnet-4-6', kind: 'agentic', status: 'success' },
    ]);
    expect(Number(runsRepo.companyStats(companyId).totalCostUsd)).toBeCloseTo(0.4);
    await vi.waitFor(() =>
      expect(Number(budgets.getOverview(companyId).companySpendUsd)).toBeCloseTo(0.4),
    );
  });

  it('ends with the reason when a budget does not allow what a tool asks', async () => {
    const admit = vi.spyOn(budgets, 'assertExecutionAllowed');
    const allowed = { allowed: true, policy: null, reason: null, approvalItem: null };
    // The start asks before its provider is found and after, and the loop before its call.
    for (let i = 0; i < 3; i++) admit.mockResolvedValueOnce(allowed);
    admit.mockResolvedValueOnce({
      allowed: false,
      policy: null,
      reason: 'Budget cap reached.',
      approvalItem: null,
    });

    const { runId, isOver } = await start(rejects);
    await isOver();

    expect(asked).toEqual(['loop']);
    expect(runsRepo.getById(runId)).toMatchObject({
      status: 'error',
      costUsd: '0.100000',
      error: expect.stringContaining('Budget cap reached.'),
    });
    expect(deps.ticketsRepo.getById(ticketId)?.status).toBe('done');
  });

  it('counts the call that was running when it was stopped', async () => {
    const { service, runId, isOver } = await start(async function* ({ signal }) {
      asked.push('loop');
      yield { delta: 'Half an answer. ' };
      await new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });
    await vi.waitFor(() => expect(asked).toEqual(['loop']));
    await new Promise((resolve) => setImmediate(resolve));
    service.stop(runId);
    await isOver();

    expect(runsRepo.getById(runId)).toMatchObject({
      status: 'cancelled',
      completionTokens: 4,
      costStatus: 'estimated',
    });
    await vi.waitFor(() =>
      expect(Number(budgets.getOverview(companyId).companySpendUsd)).toBeGreaterThan(0),
    );
  });
});
