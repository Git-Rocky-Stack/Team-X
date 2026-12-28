/** Turns the app closed on: each is asked once more after the next start, of the same person. */

import type { ProviderStreamFn, StreamMessage } from '@team-x/provider-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createScheduleItemsRepo } from '../db/repos/schedule-items.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createEventBus } from '../orchestrator/event-bus.js';
import { type Orchestrator, buildOrchestrator } from '../orchestrator/index.js';

import { recoverQueuedTurns } from './queued-turns.js';
import { startScheduledWork } from './scheduled-work.js';

const nextCycle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('turns that were queued when the app closed', () => {
  let ctx: TestDbHandle;
  let repos: ReturnType<typeof createRepos>;
  let companyId: string;
  let iris: string;
  let omar: string;
  /** Who was asked since the last start, and what they read last. */
  let asked: Array<{ name: string; lastRead: string }>;

  const createRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    runsRepo: createRunsRepo(ctx.db),
    scheduleItemsRepo: createScheduleItemsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
  });

  beforeEach(async () => {
    ctx = await makeTestDb();
    repos = createRepos();
    companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    iris = hire('Iris');
    omar = hire('Omar');
    asked = [];
  });
  afterEach(() => ctx.close());

  function hire(name: string, workspaceId = companyId): string {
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

  /** One session of the app. It starts no work until it is told to. */
  function start(): Orchestrator & { recover(): void } {
    asked = [];
    const bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    const textOf = (message: StreamMessage | undefined) => String(message?.content ?? '');
    const orchestrator = buildOrchestrator({
      ...repos,
      bus,
      calcCost: () => '0',
      resolveSystemPrompt: async () => 'system',
      resolveProvider: async (employee) => {
        const stream: ProviderStreamFn = async function* ({ messages }) {
          asked.push({ name: employee.name, lastRead: textOf(messages.at(-1)) });
          yield { delta: 'Done.' };
          yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
        };
        return { providerName: 'p', model: 'm', stream };
      },
      runInTransaction: (work) => ctx.db.transaction(work),
      slots: 4,
    });
    orchestrator.pause();
    return Object.assign(orchestrator, {
      recover: () => recoverQueuedTurns({ ...repos, bus, orchestrator }),
    });
  }

  /** Quits, starts again, and lets everything that waits run. */
  async function restart(session: Orchestrator): Promise<Orchestrator> {
    await session.shutdown();
    const next = start();
    next.recover();
    next.resume();
    for (let i = 0; i < 20; i++) await nextCycle();
    return next;
  }

  function write(threadId: string, authorId: string, content: string): string {
    const authorKind = authorId === HUMAN_USER_ID ? 'user' : 'employee';
    return repos.messagesRepo.append({ threadId, authorId, authorKind, content });
  }

  const openDm = (employeeId: string) =>
    repos.threadsRepo.getOrCreateDmThread({ companyId, employeeId, userId: HUMAN_USER_ID });

  function openTicket(assigneeId: string): { ticketId: string; threadId: string } {
    const threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: iris });
    const ticketId = repos.ticketsRepo.create({
      companyId,
      title: 'Report',
      assigneeId,
      reporterId: HUMAN_USER_ID,
      threadId,
    });
    return { ticketId, threadId };
  }

  /** Queues a message. The app closing on it is what these tests are about. */
  function ask(session: Orchestrator, threadId: string, employeeId: string, content = 'Hello') {
    const userMessageId = write(threadId, HUMAN_USER_ID, content);
    session.enqueueChat({ threadId, employeeId, userMessageId }).catch(() => undefined);
  }

  it('asks once more, and not again after another restart', async () => {
    const first = start();
    ask(first, openDm(iris), iris);

    const second = await restart(first);
    expect(asked).toEqual([{ name: 'Iris', lastRead: 'Hello' }]);

    await restart(second);
    expect(asked).toEqual([]);
  });

  it('asks about each message on its own when two waited in one conversation', async () => {
    const first = start();
    const threadId = openDm(iris);
    ask(first, threadId, iris, 'Write the report');
    ask(first, threadId, iris, 'Book the room');

    await restart(first);

    expect(asked.map(({ lastRead }) => lastRead)).toEqual(['Write the report', 'Book the room']);
  });

  it('keeps a request that no session has got to yet', async () => {
    const first = start();
    ask(first, openDm(iris), iris);
    await first.shutdown();
    const second = start();
    second.recover();

    await restart(second);

    expect(asked).toEqual([{ name: 'Iris', lastRead: 'Hello' }]);
  });

  it("asks the person the schedule names, not the ticket's owner", async () => {
    const { ticketId } = openTicket(omar);
    const itemId = repos.scheduleItemsRepo.create({
      companyId,
      title: 'Weekly numbers',
      startsAt: Date.now(),
      assigneeId: iris,
      createdById: HUMAN_USER_ID,
      ticketId,
    });
    const first = start();
    beginScheduled(first, itemId);

    await restart(first);

    expect(asked).toEqual([
      { name: 'Iris', lastRead: expect.stringContaining('Weekly numbers') as string },
    ]);
  });

  const beginScheduled = (session: Orchestrator, itemId: string) =>
    startScheduledWork(
      {
        ...repos,
        orchestrator: session,
        bus: session.bus,
        runInTransaction: (work) => ctx.db.transaction(work),
      },
      { id: 'wakeup', agentId: iris, triggerId: itemId },
      () => undefined,
    );

  describe('for a schedule entry', () => {
    const goOn = async (session: Orchestrator) => {
      session.resume();
      for (let i = 0; i < 20; i++) await nextCycle();
    };
    const changes: Array<[string, (itemId: string) => void]> = [
      ['cancelled', (id) => repos.scheduleItemsRepo.update(id, { status: 'cancelled' })],
      ['completed', (id) => repos.scheduleItemsRepo.update(id, { status: 'completed' })],
      ['deleted', (id) => repos.scheduleItemsRepo.delete(id)],
      ['given to somebody else', (id) => repos.scheduleItemsRepo.update(id, { assigneeId: omar })],
      ['moved', (id) => repos.scheduleItemsRepo.update(id, { startsAt: Date.now() + 86_400_000 })],
    ];

    function plan(): string {
      return repos.scheduleItemsRepo.create({
        companyId,
        title: 'Weekly numbers',
        startsAt: Date.now(),
        assigneeId: iris,
        createdById: HUMAN_USER_ID,
      });
    }

    describe.each([
      ['in the same session', goOn],
      ['after a restart', restart],
    ])('%s', (_when, carryOn: (session: Orchestrator) => Promise<unknown>) => {
      it.each(changes)('starts nothing once the entry is %s', async (_change, change) => {
        const first = start();
        const itemId = plan();
        beginScheduled(first, itemId);
        change(itemId);

        await carryOn(first);

        expect(asked).toEqual([]);
        expect(repos.turnRequestsRepo.list()).toEqual([]);
        // The conversation must not end on an instruction that no longer holds.
        expect(repos.messagesRepo.listByThread(openDm(iris)).at(-1)).toMatchObject({
          authorKind: 'system',
          content: 'This was called off before Iris started on it.',
        });
      });

      it('starts it when only its text has changed', async () => {
        const first = start();
        const itemId = plan();
        beginScheduled(first, itemId);
        repos.scheduleItemsRepo.update(itemId, { title: 'Weekly numbers, please' });
        await carryOn(first);
        expect(asked).toHaveLength(1);
      });
    });
  });

  it('asks somebody who gets a ticket back that they worked on before', async () => {
    const { threadId } = openTicket(iris);
    write(threadId, iris, 'I began.');
    const messageId = repos.messagesRepo.append({
      threadId,
      authorId: HUMAN_USER_ID,
      authorKind: 'system',
      content: 'Ticket reassigned to Iris.',
    });
    const first = start();
    first
      .enqueueChat({ threadId, employeeId: iris, userMessageId: messageId })
      .catch(() => undefined);

    await restart(first);

    expect(asked.map(({ name }) => name)).toEqual(['Iris']);
  });

  it('asks everybody who was asked, a colleague included', async () => {
    const { threadId } = openTicket(iris);
    const first = start();
    const userMessageId = write(threadId, HUMAN_USER_ID, 'Both of you, please.');
    first.enqueueChat({ threadId, employeeId: iris, userMessageId }).catch(() => undefined);
    const triggerMessageId = write(threadId, iris, 'Omar, can you check?');
    first
      .enqueueAgentReply({ threadId, employeeId: omar, triggerMessageId })
      .catch(() => undefined);
    expect(repos.turnRequestsRepo.list().map(({ kind }) => kind)).toEqual(['chat', 'agent-reply']);

    await first.shutdown();
    const second = start();
    second.recover();
    expect(repos.turnRequestsRepo.list().map(({ kind }) => kind)).toEqual(['chat', 'agent-reply']);
    await restart(second);

    expect(asked.map(({ name }) => name)).toEqual(['Iris', 'Omar']);
  });

  it('asks about work that was handed over while the app was closing', async () => {
    const first = start();
    const closing = first.shutdown();
    ask(first, openTicket(omar).threadId, omar, 'Delegated by Iris.');
    await closing;

    await restart(start());

    expect(asked).toEqual([{ name: 'Omar', lastRead: 'Delegated by Iris.' }]);
  });

  it('answers a question about a ticket that was already done', async () => {
    const first = start();
    const { ticketId, threadId } = openTicket(iris);
    repos.ticketsRepo.close(ticketId);
    await new Promise((resolve) => setTimeout(resolve, 5));
    ask(first, threadId, iris, 'Where did you put the report?');

    await restart(first);

    expect(asked).toEqual([{ name: 'Iris', lastRead: 'Where did you put the report?' }]);
  });

  it('leaves out what was stopped, what is done, and people who have left', async () => {
    const first = start();
    const stopped = openDm(iris);
    ask(first, stopped, iris);
    first.stopThread(stopped);
    const { ticketId, threadId } = openTicket(iris);
    ask(first, threadId, iris);
    repos.ticketsRepo.close(ticketId);
    ask(first, openDm(omar), omar);
    repos.employeesRepo.fire(omar);

    await restart(first);

    expect(asked).toEqual([]);
    expect(repos.turnRequestsRepo.list()).toEqual([]);
  });

  it('drops what waits in a workspace that is archived, and nothing of another', async () => {
    const first = start();
    const dropped = openDm(iris);
    ask(first, dropped, iris);
    const otherId = repos.companiesRepo.create({ name: 'Beta', slug: 'beta' });
    const vera = hire('Vera', otherId);
    const kept = repos.threadsRepo.getOrCreateDmThread({
      companyId: otherId,
      employeeId: vera,
      userId: HUMAN_USER_ID,
    });
    ask(first, kept, vera);

    repos.companiesRepo.archive(companyId);
    first.dropQueuedTurns(companyId);

    expect(repos.turnRequestsRepo.list().map(({ threadId }) => threadId)).toEqual([kept]);
    // The conversation shows it the way it shows a turn that was stopped.
    expect(repos.messagesRepo.listByThread(dropped).at(-1)).toMatchObject({
      authorId: iris,
      content: '',
    });
    repos.companiesRepo.restore(companyId);
    await restart(first);
    expect(asked).toEqual([{ name: 'Vera', lastRead: 'Hello' }]);
  });

  it('does not ask again after a restart for a workspace that was archived', async () => {
    const first = start();
    ask(first, openDm(iris), iris);
    await first.shutdown();
    repos.companiesRepo.archive(companyId);

    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const second = await restart(start());
    expect(repos.turnRequestsRepo.list()).toEqual([]);
    expect(log).toHaveBeenCalledOnce();

    repos.companiesRepo.restore(companyId);
    await restart(second);
    expect(asked).toEqual([]);
  });
});
