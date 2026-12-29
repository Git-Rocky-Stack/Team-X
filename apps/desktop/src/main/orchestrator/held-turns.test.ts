/** Turns that wait, are refused or are ended by a quit: what happens to them and what the person is told. */

import type { ProviderStreamFn } from '@team-x/provider-router';
import type { WorkFailedPayload, WorkQueuedPayload } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { recordEmployeeErrors } from '../boot/employee-errors.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { type EventBus, createEventBus } from './event-bus.js';
import { DROPPED_BY_ARCHIVE_MESSAGE } from './held-turns.js';

import { type BuildOrchestratorOptions, type Orchestrator, buildOrchestrator } from './index.js';

const reply: ProviderStreamFn = async function* () {
  yield { delta: 'ok' };
  yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
};

const untilAborted: ProviderStreamFn = async function* ({ signal }) {
  yield { delta: 'half' };
  await new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
};

const nextCycle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('turns that cannot run now', () => {
  let ctx: TestDbHandle;
  let bus: EventBus;
  let companyId: string;
  let employeeId: string;
  let employeesRepo: ReturnType<typeof createEmployeesRepo>;
  let companiesRepo: ReturnType<typeof createCompaniesRepo>;
  let threadsRepo: ReturnType<typeof createThreadsRepo>;
  let messagesRepo: ReturnType<typeof createMessagesRepo>;
  let runsRepo: ReturnType<typeof createRunsRepo>;

  beforeEach(async () => {
    ctx = await makeTestDb();
    bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    companiesRepo = createCompaniesRepo(ctx.db);
    employeesRepo = createEmployeesRepo(ctx.db);
    threadsRepo = createThreadsRepo(ctx.db);
    messagesRepo = createMessagesRepo(ctx.db);
    runsRepo = createRunsRepo(ctx.db);
    companyId = companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    employeeId = employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'ceo',
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
    });
    recordEmployeeErrors({ bus, employeesRepo });
  });

  afterEach(() => ctx.close());

  function build(overrides: Partial<BuildOrchestratorOptions> = {}): Orchestrator {
    return buildOrchestrator({
      bus,
      messagesRepo,
      runsRepo,
      employeesRepo,
      companiesRepo,
      threadsRepo,
      turnRequestsRepo: createTurnRequestsRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      calcCost: () => '0',
      resolveSystemPrompt: async () => 'system',
      resolveProvider: async () => ({ providerName: 'p', model: 'm', stream: reply }),
      slots: 2,
      ...overrides,
    });
  }

  function ask(orchestrator: Orchestrator) {
    const threadId = threadsRepo.create({ companyId, kind: 'dm', createdBy: employeeId });
    const userMessageId = messagesRepo.append({
      threadId,
      authorId: 'rocky',
      authorKind: 'user',
      content: 'hello',
    });
    const done = orchestrator.enqueueChat({ threadId, employeeId, userMessageId });
    const outcome = done.then(
      () => 'answered',
      (err: Error) => err.message,
    );
    return { threadId, userMessageId, outcome };
  }

  /** What the Team list shows once nobody is at work: only a real failure is red. */
  const storedStatus = () => employeesRepo.getById(employeeId)?.status;

  const payloadsOf = <T>(type: string) =>
    bus
      .replaySince(0)
      .filter((event) => event.type === type)
      .map((event) => event.payload as T);

  it('says once why a message waits, then answers it', async () => {
    const orchestrator = build();
    await orchestrator.pauseCompany(companyId, 'budget');
    const { threadId, userMessageId, outcome } = ask(orchestrator);
    orchestrator.retryHeldTurns();
    await nextCycle();

    expect(payloadsOf<WorkQueuedPayload>('work.queued')).toEqual([
      {
        threadId,
        employeeId,
        messageId: userMessageId,
        holdReason: 'budget',
        message:
          'Work is paused because a budget is used up. Iris answers once you raise the budget or approve more spending in Autonomy.',
      },
    ]);

    orchestrator.resumeCompany(companyId, 'budget');
    expect(await outcome).toBe('answered');
  });

  it('tells a message that already waits when the reason changes', async () => {
    const orchestrator = build();
    await orchestrator.pauseCompany(companyId, 'budget');
    const { outcome } = ask(orchestrator);
    await orchestrator.pauseCompany(companyId, 'meeting');
    orchestrator.resumeCompany(companyId, 'meeting');

    expect(
      payloadsOf<WorkQueuedPayload>('work.queued').map((payload) => payload.holdReason),
    ).toEqual(['budget', 'meeting', 'budget']);
    expect(orchestrator.isCompanyPaused(companyId)).toBe(true);
    expect(companiesRepo.getById(companyId)?.status).toBe('budget-paused');

    orchestrator.resumeCompany(companyId, 'budget');
    await outcome;
  });

  it('keeps a turn when its own budget check pauses the workspace', async () => {
    let capReached = true;
    const orchestrator: Orchestrator = build({
      budgetGovernance: {
        assertExecutionAllowed: async () => {
          if (capReached) void orchestrator.pauseCompany(companyId, 'budget');
          return { allowed: !capReached, policy: null, reason: 'cap', approvalItem: null };
        },
        recordRunSpend: async () => undefined,
      },
    });
    const { outcome } = ask(orchestrator);
    await nextCycle();
    expect(payloadsOf('work.failed')).toEqual([]);

    capReached = false;
    orchestrator.resumeCompany(companyId, 'budget');
    expect(await outcome).toBe('answered');
  });

  it('reports a turn that a budget refuses', async () => {
    const orchestrator = build({
      budgetGovernance: {
        assertExecutionAllowed: async () => ({
          allowed: false,
          policy: null,
          reason: 'Budget cap reached.',
          approvalItem: null,
        }),
        recordRunSpend: async () => undefined,
      },
    });
    const { outcome } = ask(orchestrator);
    expect(await outcome).toBe('Budget cap reached.');
    expect(payloadsOf<WorkFailedPayload>('work.failed').map((payload) => payload.error)).toEqual([
      'Budget cap reached.',
    ]);
    expect(storedStatus()).toBe('idle');
  });

  it('reports a turn in a meeting that is refused by a budget, a pause or an archive, but blames nobody', async () => {
    const approvalItem = { id: 'approval-1', status: 'pending' };
    const orchestrator = build({
      budgetGovernance: {
        assertExecutionAllowed: async () =>
          ({ allowed: false, policy: null, reason: 'Needs approval.', approvalItem }) as never,
        recordRunSpend: async () => undefined,
      },
    });
    const speak = () => {
      const threadId = threadsRepo.create({ companyId, kind: 'meeting', createdBy: employeeId });
      return orchestrator
        .runMeetingTurn({ threadId, employeeId, messageId: 'agenda', prompt: 'Speak.' })
        .catch((err: Error) => err.message);
    };
    expect(await speak()).toBe('Needs approval.');
    await orchestrator.pauseCompany(companyId, 'person');
    expect(await speak()).toMatch(/paused/i);
    companiesRepo.archive(companyId);
    expect(await speak()).toBe('This workspace is archived.');

    expect(payloadsOf('work.failed')).toHaveLength(3);
    expect(storedStatus()).toBe('idle');
  });

  it('leaves somebody who only waits for an approval as they are', async () => {
    const approvalItem = { id: 'approval-1', status: 'pending' };
    const orchestrator = build({
      budgetGovernance: {
        assertExecutionAllowed: async () =>
          ({ allowed: false, policy: null, reason: 'Needs approval.', approvalItem }) as never,
        recordRunSpend: async () => undefined,
      },
    });
    ask(orchestrator);
    await nextCycle();
    await nextCycle();
    expect(payloadsOf<WorkQueuedPayload>('work.queued')).toMatchObject([
      { employeeId, holdReason: 'budget-approval' },
    ]);
    expect(storedStatus()).toBe('idle');
  });

  it('shows the error of a provider that cannot be used, until the next turn starts', async () => {
    let key: string | null = null;
    const orchestrator = build({
      resolveProvider: async () => {
        if (!key) throw new Error('OpenAI has no key.');
        return { providerName: 'p', model: 'm', stream: reply };
      },
    });
    expect(await ask(orchestrator).outcome).toBe('OpenAI has no key.');
    expect(storedStatus()).toBe('error');

    key = 'sk-test';
    expect(await ask(orchestrator).outcome).toBe('answered');
    expect(storedStatus()).toBe('idle');
  });

  it('reports a turn that fails before its run starts', async () => {
    const orchestrator = build({
      resolveSystemPrompt: async () => {
        throw new Error('The role file is damaged.');
      },
    });
    await ask(orchestrator).outcome;
    expect(payloadsOf<WorkFailedPayload>('work.failed').map((payload) => payload.error)).toEqual([
      'The role file is damaged.',
    ]);
    expect(storedStatus()).toBe('error');
  });

  it('refuses only the turn whose provider failed when another one is stopped meanwhile', async () => {
    let failFirst: (err: Error) => void = () => undefined;
    let calls = 0;
    const orchestrator = build({
      resolveProvider: () => {
        calls++;
        if (calls > 1) {
          return Promise.resolve({ providerName: 'p', model: 'm', stream: reply });
        }
        return new Promise((_resolve, reject) => {
          failFirst = reject;
        });
      },
    });
    const refused = ask(orchestrator);
    const kept = ask(orchestrator);
    await nextCycle();
    orchestrator.stopThread(refused.threadId);
    failFirst(new Error('no key'));

    expect(await refused.outcome).toBe('Run canceled by user');
    expect(await kept.outcome).toBe('answered');
    expect(payloadsOf('work.failed')).toEqual([]);
  });

  it('gives no work to somebody who was fired while it waited', async () => {
    const orchestrator = build();
    await orchestrator.pauseCompany(companyId);
    const { outcome } = ask(orchestrator);
    employeesRepo.fire(employeeId);
    orchestrator.resumeCompany(companyId);

    expect(await outcome).toMatch(/^Not answered, because .+ no longer works here\.$/);
    expect(payloadsOf('work.failed')).toHaveLength(1);
    expect(runsRepo.listByEmployee(employeeId)).toEqual([]);
  });

  it('calls no model for a workspace that was archived while its provider was looked up', async () => {
    let isAsked = false;
    const orchestrator = build({
      resolveProvider: async () => {
        companiesRepo.archive(companyId);
        const stream: ProviderStreamFn = async function* () {
          isAsked = true;
          yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
        };
        return { providerName: 'p', model: 'm', stream };
      },
    });
    const { outcome } = ask(orchestrator);
    await nextCycle();
    await nextCycle();
    orchestrator.retryHeldTurns();

    expect(await outcome).toBe(DROPPED_BY_ARCHIVE_MESSAGE);
    expect(isAsked).toBe(false);
    await orchestrator.shutdown();
  });

  it('gives up a turn of an archived workspace although the workspace is paused too', async () => {
    const orchestrator = build();
    await orchestrator.pauseCompany(companyId, 'person');
    companiesRepo.archive(companyId);

    expect(await ask(orchestrator).outcome).toBe(DROPPED_BY_ARCHIVE_MESSAGE);
    await orchestrator.shutdown();
  });

  it('says so when archiving drops a message, so that nothing goes on waiting for it', async () => {
    const orchestrator = build();
    await orchestrator.pauseCompany(companyId, 'budget');
    const { threadId, userMessageId, outcome } = ask(orchestrator);
    companiesRepo.archive(companyId);

    orchestrator.dropQueuedTurns(companyId);

    expect(await outcome).toBe(DROPPED_BY_ARCHIVE_MESSAGE);
    expect(payloadsOf<WorkFailedPayload>('work.failed')).toEqual([
      {
        threadId,
        employeeId,
        messageId: userMessageId,
        error: 'Not answered, because the workspace was archived. Send it again to get an answer.',
        heldBack: true,
      },
    ]);
    expect(storedStatus()).toBe('idle');
  });

  it('ends a long answer when the app closes', async () => {
    const orchestrator = build({
      resolveProvider: async () => ({ providerName: 'p', model: 'm', stream: untilAborted }),
      shutdownGraceMs: 1,
    });
    const { outcome } = ask(orchestrator);
    while (runsRepo.listByEmployee(employeeId).length === 0) await nextCycle();

    await orchestrator.shutdown();

    expect(await outcome).toMatch(/app closed/);
    expect(runsRepo.listByEmployee(employeeId)[0]?.status).toBe('cancelled');
    expect(storedStatus()).toBe('idle');
  });
});
