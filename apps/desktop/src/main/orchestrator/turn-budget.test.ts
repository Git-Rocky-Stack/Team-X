/**
 * Money and turns, through the real budget service. A budget can be used up
 * while a turn is being prepared, and a routine pays for the ticket it opened.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recoverQueuedTurns } from '../boot/queued-turns.js';
import { HUMAN_USER_ID } from '../db/human-user.js';
import { createBudgetsRepo } from '../db/repos/budgets.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createScheduleItemsRepo } from '../db/repos/schedule-items.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TurnSource, createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import {
  type BudgetGovernanceService,
  type CreateBudgetPolicyInput,
  createBudgetGovernanceService,
} from '../services/budget-governance-service.js';

import { createEventBus } from './event-bus.js';

import { type Orchestrator, buildOrchestrator } from './index.js';

describe('a turn and the budgets it counts against', () => {
  let ctx: TestDbHandle;
  let repos: ReturnType<typeof createRepos>;
  let bus: ReturnType<typeof createEventBus>;
  let budgets: BudgetGovernanceService;
  let orchestrator: Orchestrator;
  let companyId: string;
  let iris: string;
  let modelCalls: number;
  let preparations: number;
  /** Holds the prompt of the next turn until it is opened. */
  let gate: Promise<void> | undefined;
  /** Holds the reply of the next model call until it is opened. */
  let streamGate: Promise<void> | undefined;
  /** The runtime profile Iris is bound to. */
  let profileId: string | null;

  const createRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    scheduleItemsRepo: createScheduleItemsRepo(ctx.db),
    routinesRepo: createRoutinesRepo(ctx.db),
    runsRepo: createRunsRepo(ctx.db, { isPriceKnown: () => true }),
    budgetsRepo: createBudgetsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
  });

  const build = () =>
    buildOrchestrator({
      ...repos,
      bus,
      budgetGovernance: budgets,
      runInTransaction: (work) => ctx.db.transaction(work),
      calcCost: () => '1.000000',
      resolveSystemPrompt: async () => {
        preparations += 1;
        await gate;
        return 'system';
      },
      resolveProvider: async () => ({
        providerName: 'p',
        model: 'm',
        runtimeProfileId: profileId,
        stream: async function* () {
          modelCalls += 1;
          await streamGate;
          yield { delta: 'Done.' };
          yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
        },
      }),
      slots: 1,
      shutdownGraceMs: 1,
    });

  beforeEach(async () => {
    ctx = await makeTestDb();
    repos = createRepos();
    companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    iris = hire(companyId, 'Iris');
    bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    modelCalls = 0;
    preparations = 0;
    gate = undefined;
    streamGate = undefined;
    profileId = null;
    budgets = createBudgetGovernanceService({
      ...repos,
      runInTransaction: (work) => ctx.db.transaction(work),
      runtimeProfilesService: {
        getProfileForEmployee: () => (profileId ? { id: profileId } : null),
      },
      bus,
      orchestrator: {
        pauseCompany: async (id) => {
          void orchestrator.pauseCompany(id, 'budget');
        },
        resumeCompany: (id) => orchestrator.resumeCompany(id, 'budget'),
        isPausedForBudget: (id) => orchestrator.isCompanyPaused(id, 'budget'),
        retryHeldTurns: () => orchestrator.retryHeldTurns(),
      },
    });
    orchestrator = build();
  });
  afterEach(async () => {
    await orchestrator.shutdown();
    ctx.close();
  });

  function hire(workspaceId: string, name: string): string {
    return repos.employeesRepo.create({
      companyId: workspaceId,
      rolePackId: 'pack',
      roleId: name,
      roleMdSha: 'sha',
      level: 'ic',
      name,
      title: name,
    });
  }

  function openTicket(title: string): { ticketId: string; threadId: string } {
    const threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: iris });
    const ticketId = repos.ticketsRepo.create({
      companyId,
      title,
      assigneeId: iris,
      reporterId: HUMAN_USER_ID,
      threadId,
    });
    return { ticketId, threadId };
  }

  /** Settles to why there was no answer, or null. */
  function ask(threadId: string, employeeId = iris, source?: TurnSource): Promise<string | null> {
    const userMessageId = repos.messagesRepo.append({
      threadId,
      authorId: HUMAN_USER_ID,
      authorKind: 'user',
      content: 'Go on',
    });
    return orchestrator
      .enqueueChat({ threadId, employeeId, userMessageId, source })
      .then(() => null)
      .catch((err: Error) => err.message);
  }

  async function spend(costUsd: string, threadId?: string): Promise<void> {
    const runId = repos.runsRepo.start({
      employeeId: iris,
      provider: 'p',
      model: 'm',
      threadId,
      runtimeProfileId: profileId,
    });
    repos.runsRepo.finish(runId, {
      status: 'success',
      promptTokens: 1,
      completionTokens: 1,
      latencyMs: 1,
      costUsd,
    });
    await budgets.recordRunSpend(runId);
  }

  const setBudget = (extra: Partial<CreateBudgetPolicyInput> = {}) =>
    budgets.createPolicy({
      companyId,
      scopeKind: 'company',
      scopeRefId: companyId,
      hardCapUsd: '5',
      ...extra,
    });
  const heldBecause = (threadId: string) => orchestrator.listWaiting(threadId)[0]?.heldBecause;

  describe('while its prompt is prepared', () => {
    let threadId: string;
    let open: () => void;
    let outcome: Promise<string | null>;

    async function prepare(): Promise<void> {
      gate = new Promise((resolve) => {
        open = resolve;
      });
      ({ threadId } = openTicket('Report'));
      outcome = ask(threadId);
      await vi.waitFor(() => expect(preparations).toBe(1));
    }

    it('is held once its budget is used up, and answered once after that is raised', async () => {
      const policyId = setBudget({ autoPause: true });
      await prepare();
      await spend('6');
      open();

      await vi.waitFor(() => expect(heldBecause(threadId)).toContain('a budget is used up'));
      expect(modelCalls).toBe(0);
      expect(repos.runsRepo.listByEmployee(iris)).toHaveLength(1);
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);

      budgets.updatePolicy({ policyId, hardCapUsd: '50' });
      expect(await outcome).toBeNull();
      expect(modelCalls).toBe(1);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
    });

    it('is refused once a cap without a pause is reached', async () => {
      setBudget({ autoPause: false });
      await prepare();
      await spend('6');
      open();

      expect(await outcome).toContain('Budget cap reached');
      expect(modelCalls).toBe(0);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
    });

    it('waits for a decision with its slot free, and is answered once after approval', async () => {
      setBudget({ requireApprovalAboveUsd: '4' });
      await prepare();
      await spend('4.5');
      open();
      await vi.waitFor(() => expect(heldBecause(threadId)).toContain('your decision'));
      expect(modelCalls).toBe(0);

      const beta = repos.companiesRepo.create({ name: 'Beta', slug: 'beta' });
      const vera = hire(beta, 'Vera');
      const elsewhere = repos.threadsRepo.create({
        companyId: beta,
        kind: 'dm',
        createdBy: vera,
      });
      expect(await ask(elsewhere, vera)).toBeNull();
      expect(modelCalls).toBe(1);

      const [request] = budgets.listApprovalItems({ companyId, status: 'pending' });
      repos.budgetsRepo.resolveApprovalItem({ itemId: request?.id ?? '', status: 'approved' });
      await budgets.reevaluateCompanyPause(companyId);
      expect(await outcome).toBeNull();
      expect(modelCalls).toBe(2);
    });

    it.each(['person', 'meeting'] as const)('is held by a pause for a %s', async (reason) => {
      await prepare();
      const drained = orchestrator.pauseCompany(companyId, reason);
      open();
      await drained;
      expect(heldBecause(threadId)).toContain('Iris answers when');
      expect(modelCalls).toBe(0);

      orchestrator.resumeCompany(companyId, reason);
      expect(await outcome).toBeNull();
      expect(modelCalls).toBe(1);
    });

    it('goes before what was asked after it, also when it was held', async () => {
      await prepare();
      const later = ask(threadId);
      const drained = orchestrator.pauseCompany(companyId, 'person');
      open();
      await drained;
      const [first, second] = repos.messagesRepo.listByThread(threadId);
      expect(orchestrator.listWaiting(threadId).map(({ messageId }) => messageId)).toEqual([
        first?.id,
        second?.id,
      ]);
      orchestrator.resumeCompany(companyId, 'person');
      expect(await Promise.all([outcome, later])).toEqual([null, null]);
    });
  });

  describe('while Iris goes from one runtime profile to another', () => {
    let threadId: string;
    const spentThrough = (scopeRefId: string) =>
      budgets
        .listLedgerEntries({ companyId, scopeKind: 'runtime-profile', scopeRefId })
        .map(({ amountUsd }) => Number(amountUsd));
    beforeEach(() => {
      profileId = 'profile-a';
      ({ threadId } = openTicket('Report'));
    });

    it('is held to the budget of the one its call would go through', async () => {
      setBudget({ scopeKind: 'runtime-profile', scopeRefId: 'profile-a' });
      let open = (): void => undefined;
      gate = new Promise((resolve) => {
        open = resolve;
      });
      const outcome = ask(threadId);
      await vi.waitFor(() => expect(preparations).toBe(1));
      await spend('6');
      profileId = 'profile-b';
      open();

      // Not through the first, which is used up. It is prepared again for the second.
      expect(await outcome).toBeNull();
      expect(preparations).toBe(2);
      expect(modelCalls).toBe(1);
      expect(spentThrough('profile-a')).toEqual([6]);
      expect(spentThrough('profile-b')).toEqual([1]);
    });

    it('is refused when both of them are used up', async () => {
      for (const scopeRefId of ['profile-a', 'profile-b']) {
        setBudget({ scopeKind: 'runtime-profile', scopeRefId });
      }
      let open = (): void => undefined;
      gate = new Promise((resolve) => {
        open = resolve;
      });
      const outcome = ask(threadId);
      await vi.waitFor(() => expect(preparations).toBe(1));
      await spend('6');
      profileId = 'profile-b';
      await spend('6');
      open();

      expect(await outcome).toContain("this runtime profile's budget");
      expect(modelCalls).toBe(0);
    });

    it('is charged to the one its call went through', async () => {
      let open = (): void => undefined;
      streamGate = new Promise((resolve) => {
        open = resolve;
      });
      const outcome = ask(threadId);
      await vi.waitFor(() => expect(modelCalls).toBe(1));
      profileId = 'profile-b';
      open();

      expect(await outcome).toBeNull();
      expect(spentThrough('profile-a')).toEqual([1]);
      expect(spentThrough('profile-b')).toEqual([]);
    });
  });

  describe("on a routine's ticket", () => {
    let routineId: string;
    let ticket: { ticketId: string; threadId: string };

    beforeEach(async () => {
      routineId = repos.routinesRepo.create({
        companyId,
        name: 'Weekly',
        slug: 'weekly',
        triggerKind: 'weekly',
        scheduleJson: '{}',
        workConfigJson: '{}',
      });
      ticket = openTicket('Weekly report');
      repos.routinesRepo.createRun({
        companyId,
        routineId,
        status: 'success',
        reason: 'manual',
        startedAt: 1,
        ticketId: ticket.ticketId,
      });
      setBudget({ scopeKind: 'routine', scopeRefId: routineId });
      await spend('6', ticket.threadId);
    });

    const spentByRoutine = () =>
      budgets
        .listLedgerEntries({ companyId, scopeKind: 'routine', scopeRefId: routineId })
        .reduce((sum, entry) => sum + Number(entry.amountUsd), 0);

    it("stops at the routine's own cap, and other tickets go on", async () => {
      expect(await ask(ticket.threadId)).toContain("this routine's budget");
      expect(modelCalls).toBe(0);
      expect(spentByRoutine()).toBe(6);

      expect(await ask(openTicket('Something else').threadId)).toBeNull();
      expect(modelCalls).toBe(1);
    });

    it('stops there after a restart too', async () => {
      orchestrator.pause();
      const outcome = ask(ticket.threadId);
      await orchestrator.shutdown();
      await outcome;
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      orchestrator = build();
      recoverQueuedTurns({ ...repos, bus, orchestrator });

      await vi.waitFor(() => expect(repos.turnRequestsRepo.list()).toEqual([]));
      expect(modelCalls).toBe(0);
      expect(spentByRoutine()).toBe(6);
    });

    describe('when the schedule asks for it in another conversation', () => {
      let threadId: string;
      let source: TurnSource;
      beforeEach(() => {
        threadId = repos.threadsRepo.create({ companyId, kind: 'dm', createdBy: iris });
        const startsAt = Date.now();
        const scheduleItemId = repos.scheduleItemsRepo.create({
          companyId,
          title: 'Weekly numbers',
          startsAt,
          createdById: HUMAN_USER_ID,
          assigneeId: iris,
          ticketId: ticket.ticketId,
        });
        source = { kind: 'schedule', scheduleItemId, startsAt };
      });

      it("stops at the routine's cap", async () => {
        expect(await ask(threadId, iris, source)).toContain("this routine's budget");
        expect(modelCalls).toBe(0);
      });

      it('stops there after a restart too', async () => {
        orchestrator.pause();
        const outcome = ask(threadId, iris, source);
        await orchestrator.shutdown();
        await outcome;
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        orchestrator = build();
        recoverQueuedTurns({ ...repos, bus, orchestrator });
        await vi.waitFor(() => expect(repos.turnRequestsRepo.list()).toEqual([]));
        expect(modelCalls).toBe(0);
      });

      it('charges the routine, and not for what else is said there', async () => {
        const [policy] = budgets.listPolicies(companyId);
        budgets.updatePolicy({ policyId: policy?.id ?? '', hardCapUsd: '50' });
        expect(await ask(threadId, iris, source)).toBeNull();
        expect(spentByRoutine()).toBe(7);
        expect(await ask(threadId)).toBeNull();
        expect(modelCalls).toBe(2);
        expect(spentByRoutine()).toBe(7);
      });
    });

    it('stops there in a conversation of its own that is about the ticket', async () => {
      const threadId = repos.threadsRepo.create({
        companyId,
        kind: 'proactive',
        createdBy: iris,
        ticketId: ticket.ticketId,
      });
      expect(await ask(threadId)).toContain("this routine's budget");
      expect(modelCalls).toBe(0);
    });
  });
});
