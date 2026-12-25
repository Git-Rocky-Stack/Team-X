/**
 * What the handlers do about work that waits: a message is taken on whole or not
 * at all, and what a person calls off does not start, now or after a restart.
 */

import type { ProviderStreamFn } from '@team-x/provider-router';
import { AUTO_THREAD_ID } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recoverQueuedTurns } from '../boot/queued-turns.js';
import { startScheduledWork } from '../boot/scheduled-work.js';
import { createAgentWakeupRequestsRepo } from '../db/repos/agent-wakeup-requests.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createGoalsRepo } from '../db/repos/goals.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createProjectsRepo } from '../db/repos/projects.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createScheduleItemsRepo } from '../db/repos/schedule-items.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createEventBus } from '../orchestrator/event-bus.js';
import { type Orchestrator, buildOrchestrator } from '../orchestrator/index.js';
import { makeHandlerDeps } from '../test-utils/handler-deps.js';

import { type IpcHandlers, createIpcHandlers } from './handlers.js';

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

describe('work that waits, and the person who asked for it', () => {
  let ctx: TestDbHandle;
  let repos: ReturnType<typeof createRepos>;
  let bus: ReturnType<typeof createEventBus>;
  let orchestrator: Orchestrator;
  let handlers: IpcHandlers;
  let companyId: string;
  let iris: string;
  let omar: string;
  let asked: Array<{ name: string; lastRead: string }>;
  let gate: Promise<void> | undefined;
  let preparations: number;

  const createRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    runsRepo: createRunsRepo(ctx.db),
    eventsRepo: createEventsRepo(ctx.db),
    goalsRepo: createGoalsRepo(ctx.db),
    projectsRepo: createProjectsRepo(ctx.db),
    scheduleItemsRepo: createScheduleItemsRepo(ctx.db),
    agentWakeupRequestsRepo: createAgentWakeupRequestsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
  });
  const runInTransaction = <T>(work: () => T): T => ctx.db.transaction(work);

  function start(): void {
    asked = [];
    orchestrator = buildOrchestrator({
      ...repos,
      bus,
      runInTransaction,
      calcCost: () => '0',
      resolveSystemPrompt: async () => {
        preparations += 1;
        await gate;
        return 'system';
      },
      resolveProvider: async (employee) => {
        const stream: ProviderStreamFn = async function* ({ messages }) {
          asked.push({ name: employee.name, lastRead: String(messages.at(-1)?.content) });
          yield { delta: 'Done.' };
          yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
        };
        return { providerName: 'p', model: 'm', stream };
      },
      slots: 4,
      shutdownGraceMs: 1,
    });
    handlers = createIpcHandlers(
      makeHandlerDeps({ ...repos, bus, orchestrator, runInTransaction }),
    );
  }

  async function restart(): Promise<void> {
    await orchestrator.shutdown();
    gate = undefined;
    start();
    recoverQueuedTurns({ ...repos, bus, orchestrator });
    await settle();
  }

  beforeEach(async () => {
    ctx = await makeTestDb();
    repos = createRepos();
    bus = createEventBus({ repo: repos.eventsRepo });
    companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    [iris, omar] = ['Iris', 'Omar'].map((name) =>
      repos.employeesRepo.create({
        companyId,
        rolePackId: 'pack',
        roleId: name,
        roleMdSha: 'sha',
        level: 'ic',
        name,
        title: name,
      }),
    ) as [string, string];
    gate = undefined;
    preparations = 0;
    start();
  });
  afterEach(async () => {
    await orchestrator.shutdown();
    ctx.close();
  });

  describe('a message', () => {
    const send = () =>
      handlers.chatSend({ threadId: AUTO_THREAD_ID, employeeId: iris, content: 'Hello' });
    const said = () =>
      repos.threadsRepo
        .listByCompany(companyId)
        .flatMap(({ id }) => repos.messagesRepo.listByThread(id))
        .map(({ content }) => content);

    it('is not taken on without its place in the queue, and can be sent again', async () => {
      ctx.raw.run(
        "CREATE TRIGGER broken BEFORE INSERT ON turn_requests BEGIN SELECT RAISE(ABORT, 'disk full'); END",
      );
      await expect(send()).rejects.toThrow('disk full');
      expect(said()).toEqual([]);

      ctx.raw.run('DROP TRIGGER broken');
      orchestrator.pause();
      await send();
      expect(said()).toEqual(['Hello']);
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);

      await restart();
      expect(asked).toEqual([{ name: 'Iris', lastRead: 'Hello' }]);
    });
  });

  describe('a schedule entry', () => {
    let itemId: string;

    beforeEach(async () => {
      ({ scheduleItemId: itemId } = await handlers.scheduleCreate({
        companyId,
        title: 'Weekly numbers',
        startsAt: Date.now(),
        assigneeId: iris,
      }));
    });
    const begin = () =>
      startScheduledWork(
        { ...repos, bus, orchestrator, runInTransaction },
        { agentId: iris, triggerId: itemId },
      );

    it.each([
      ['cancelled', () => handlers.scheduleUpdate({ scheduleItemId: itemId, status: 'cancelled' })],
      ['completed', () => handlers.scheduleComplete({ scheduleItemId: itemId })],
      ['deleted', () => handlers.scheduleDelete({ scheduleItemId: itemId })],
    ])('leaves the queue at once when it is %s', async (_how, callOff) => {
      orchestrator.pause();
      begin();
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);
      await callOff();
      expect(repos.turnRequestsRepo.list()).toEqual([]);
      await restart();
      expect(asked).toEqual([]);
    });

    it('is asked for once when it is cancelled and planned again for the same time', async () => {
      orchestrator.pause();
      begin();
      await handlers.scheduleUpdate({ scheduleItemId: itemId, status: 'cancelled' });
      await handlers.scheduleUpdate({ scheduleItemId: itemId, status: 'scheduled' });
      begin();
      orchestrator.resume();
      await settle();
      expect(asked).toHaveLength(1);
    });

    it('does not start when it is cancelled while the prompt is prepared', async () => {
      let open = (): void => undefined;
      gate = new Promise((resolve) => {
        open = resolve;
      });
      begin();
      await vi.waitFor(() => expect(preparations).toBe(1));
      await handlers.scheduleUpdate({ scheduleItemId: itemId, status: 'cancelled' });
      open();
      await settle();
      expect(asked).toEqual([]);
      expect(repos.runsRepo.listByEmployee(iris)).toEqual([]);
    });

    it('is not written into the conversation without its place in the queue', () => {
      ctx.raw.run(
        "CREATE TRIGGER broken BEFORE INSERT ON turn_requests BEGIN SELECT RAISE(ABORT, 'disk full'); END",
      );
      expect(begin).toThrow('disk full');
      const threads = repos.threadsRepo.listByCompany(companyId);
      expect(threads.flatMap(({ id }) => repos.messagesRepo.listByThread(id))).toEqual([]);
    });
  });

  describe('somebody taken off a ticket', () => {
    let ticketId: string;

    beforeEach(async () => {
      ({ ticketId } = await handlers.ticketsCreate({
        companyId,
        title: 'Report',
        assigneeId: omar,
      }));
      await settle();
      asked = [];
      preparations = 0;
    });
    const add = () => handlers.ticketsAddParticipant({ ticketId, employeeId: iris });
    const remove = () => handlers.ticketsRemoveParticipant({ ticketId, employeeId: iris });

    it('is not asked any more, and the others are', async () => {
      orchestrator.pause();
      await add();
      await handlers.ticketsAddComment({ ticketId, content: 'Any news?' });
      await remove();
      orchestrator.resume();
      await settle();
      expect(asked).toEqual([{ name: 'Omar', lastRead: 'Any news?' }]);
    });

    it('is not asked after a restart either', async () => {
      orchestrator.pause();
      await add();
      await remove();
      expect(repos.turnRequestsRepo.list()).toEqual([]);
      await restart();
      expect(asked).toEqual([]);
    });

    it('is not asked when it happens while the prompt is prepared', async () => {
      let open = (): void => undefined;
      gate = new Promise((resolve) => {
        open = resolve;
      });
      await add();
      await vi.waitFor(() => expect(preparations).toBe(1));
      await remove();
      open();
      await settle();
      expect(asked).toEqual([]);
      expect(repos.runsRepo.listByEmployee(iris)).toEqual([]);
    });

    describe('who has written there', () => {
      const comment = () => handlers.ticketsAddComment({ ticketId, content: 'Any news?' });
      const askedAgain = async () => {
        asked = [];
        await comment();
        await settle();
        return asked.map(({ name }) => name).sort();
      };
      const participants = async () =>
        (await handlers.ticketsGet({ ticketId })).participants.map(({ name }) => name);

      beforeEach(async () => {
        await add();
        await settle();
        const threadId = String(repos.ticketsRepo.getById(ticketId)?.threadId);
        const authors = repos.messagesRepo.listByThread(threadId).map((row) => row.authorId);
        expect(authors).toContain(iris);
        await remove();
      });

      it('stays off it, also after a restart', async () => {
        expect(await participants()).toEqual(['Omar']);
        expect(await askedAgain()).toEqual(['Omar']);
        await restart();
        expect(await askedAgain()).toEqual(['Omar']);
      });

      it.each([
        ['added', () => add()],
        ['given the ticket', () => handlers.ticketsAssign({ ticketId, assigneeId: iris })],
      ])('is asked again once they are %s', async (_how, putBack) => {
        await putBack();
        await settle();
        expect(await participants()).toContain('Iris');
        expect(await askedAgain()).toEqual(['Iris', 'Omar']);
      });

      it('gets work that is scheduled for it in their own chat', async () => {
        const { scheduleItemId } = await handlers.scheduleCreate({
          companyId,
          title: 'Weekly numbers',
          startsAt: Date.now(),
          assigneeId: iris,
          ticketId,
        });
        asked = [];
        startScheduledWork(
          { ...repos, bus, orchestrator, runInTransaction },
          { agentId: iris, triggerId: scheduleItemId },
        );
        await settle();
        expect(asked).toEqual([
          { name: 'Iris', lastRead: expect.stringContaining('Weekly numbers') },
        ]);
        expect(await participants()).toEqual(['Omar']);
        expect(await askedAgain()).toEqual(['Omar']);
      });
    });

    it('goes on with their other work', async () => {
      orchestrator.pause();
      await add();
      await handlers.chatSend({ threadId: AUTO_THREAD_ID, employeeId: iris, content: 'Hello' });
      await remove();
      orchestrator.resume();
      await settle();
      expect(asked).toEqual([{ name: 'Iris', lastRead: 'Hello' }]);
    });
  });
});
