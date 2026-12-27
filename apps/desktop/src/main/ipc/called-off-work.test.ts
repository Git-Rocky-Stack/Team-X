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
import { createColleagueAssignment } from '../orchestrator/colleague-assignment.js';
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
  /** What each reply waits for before it says anything. */
  let answering: Promise<void> | undefined;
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
          await answering;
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

  /** The wakeup that a schedule entry of `iris` waits for. */
  const wakeupOf = (scheduleItemId: string) => ({
    id: String(repos.scheduleItemsRepo.getById(scheduleItemId)?.wakeupRequestId),
    agentId: iris,
    triggerId: scheduleItemId,
  });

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
    answering = undefined;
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
        wakeupOf(itemId),
        () => undefined,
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

    it('starts once, at its new time, when its old wakeup could not be cancelled', async () => {
      const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(repos.agentWakeupRequestsRepo, 'cancel').mockImplementationOnce(() => {
        throw new Error('disk full');
      });
      const deps = { ...repos, bus, orchestrator, runInTransaction };
      const old = wakeupOf(itemId);
      await handlers.scheduleUpdate({ scheduleItemId: itemId, startsAt: Date.now() + 60_000 });
      expect(report).toHaveBeenCalledTimes(1);
      expect(repos.agentWakeupRequestsRepo.getById(old.id)?.status).toBe('pending');

      startScheduledWork(deps, old, () => undefined);
      await settle();
      expect(asked).toEqual([]);

      startScheduledWork(deps, wakeupOf(itemId), () => undefined);
      await settle();
      expect(asked).toHaveLength(1);
    });

    it.each([
      [
        'planned anew',
        'INSERT ON agent_wakeup_requests',
        () => handlers.scheduleUpdate({ scheduleItemId: itemId, startsAt: Date.now() + 60_000 }),
      ],
      [
        'completed',
        'UPDATE ON schedule_items',
        () => handlers.scheduleComplete({ scheduleItemId: itemId }),
      ],
      [
        'deleted',
        'DELETE ON schedule_items',
        () => handlers.scheduleDelete({ scheduleItemId: itemId }),
      ],
    ])('still starts when it could not be %s', async (_how, write, change) => {
      orchestrator.pause();
      begin();
      const before = repos.scheduleItemsRepo.getById(itemId);
      ctx.raw.run(
        `CREATE TRIGGER broken BEFORE ${write} BEGIN SELECT RAISE(ABORT, 'disk full'); END`,
      );
      await expect(change()).rejects.toThrow('disk full');
      expect(repos.scheduleItemsRepo.getById(itemId)).toEqual(before);
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);
      orchestrator.resume();
      await settle();
      expect(asked).toEqual([
        { name: 'Iris', lastRead: expect.stringContaining('Weekly numbers') },
      ]);
    });

    it.each([
      ['finished', false],
      ['finished and reopened', true],
    ])('does not start in a direct chat once its ticket is %s', async (_how, isReopened) => {
      const { ticketId } = await handlers.ticketsCreate({
        companyId,
        title: 'Report',
        description: '',
      });
      await handlers.scheduleUpdate({ scheduleItemId: itemId, ticketId });
      orchestrator.pause();
      begin();
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);
      await handlers.ticketsClose({ ticketId });
      expect(repos.turnRequestsRepo.list()).toEqual([]);
      if (isReopened) await handlers.ticketsReopen({ ticketId });
      orchestrator.resume();
      await settle();
      expect(asked).toEqual([]);
    });

    it('does not start in a direct chat when the queue never heard that its ticket is done', async () => {
      const { ticketId } = await handlers.ticketsCreate({
        companyId,
        title: 'Report',
        description: '',
      });
      await handlers.scheduleUpdate({ scheduleItemId: itemId, ticketId });
      orchestrator.pause();
      begin();
      repos.ticketsRepo.close(ticketId);
      await restart();
      expect(asked).toEqual([]);
    });

    it('keeps its time and its wakeup when the new one cannot be stored', async () => {
      const before = repos.scheduleItemsRepo.getById(itemId);
      ctx.raw.run(
        "CREATE TRIGGER broken BEFORE INSERT ON agent_wakeup_requests BEGIN SELECT RAISE(ABORT, 'disk full'); END",
      );
      await expect(
        handlers.scheduleUpdate({ scheduleItemId: itemId, startsAt: Date.now() + 60_000 }),
      ).rejects.toThrow('disk full');
      expect(repos.scheduleItemsRepo.getById(itemId)).toEqual(before);
      expect(repos.agentWakeupRequestsRepo.getById(wakeupOf(itemId).id)?.status).toBe('pending');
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
          wakeupOf(scheduleItemId),
          () => undefined,
        );
        await settle();
        expect(asked).toEqual([
          { name: 'Iris', lastRead: expect.stringContaining('Weekly numbers') },
        ]);
        expect(await participants()).toEqual(['Omar']);
        expect(await askedAgain()).toEqual(['Omar']);
      });
    });

    describe('who has scheduled work there', () => {
      let itemId: string;
      const wakeups = () =>
        repos.agentWakeupRequestsRepo
          .listByAgent(iris)
          .filter(({ status, triggerType }) => status === 'pending' && triggerType === 'schedule');
      /** What the heartbeat does with the wakeups that are due. */
      const beat = () => {
        for (const wakeup of wakeups()) {
          startScheduledWork({ ...repos, bus, orchestrator, runInTransaction }, wakeup, () =>
            repos.agentWakeupRequestsRepo.markAsCompleted(wakeup.id, {}),
          );
        }
      };

      beforeEach(async () => {
        await add();
        await settle();
        asked = [];
        ({ scheduleItemId: itemId } = await handlers.scheduleCreate({
          companyId,
          title: 'Weekly numbers',
          startsAt: Date.now(),
          assigneeId: iris,
          ticketId,
        }));
      });
      const expectOnceInOwnChat = async () => {
        await settle();
        expect(asked).toEqual([
          { name: 'Iris', lastRead: expect.stringContaining('Weekly numbers') },
        ]);
        expect(wakeups()).toEqual([]);
        expect(repos.turnRequestsRepo.list()).toEqual([]);
        const { participants } = await handlers.ticketsGet({ ticketId });
        expect(participants.map(({ name }) => name)).toEqual(['Omar']);
        const threadId = String(repos.ticketsRepo.getById(ticketId)?.threadId);
        const replies = repos.messagesRepo.listByThread(threadId).slice(-1);
        expect(replies[0]?.content).toContain('Iris was removed from this ticket.');
      };

      it('gets it in their own chat when it was still ahead', async () => {
        await remove();
        beat();
        await expectOnceInOwnChat();
      });

      it('gets it in their own chat when it was already waiting for its turn', async () => {
        orchestrator.pause();
        beat();
        expect(repos.turnRequestsRepo.list()).toHaveLength(1);
        await remove();
        expect(repos.turnRequestsRepo.list()).toEqual([]);
        beat();
        await restart();
        beat();
        await expectOnceInOwnChat();
      });

      it('does it once when the app closed in the middle of it', async () => {
        orchestrator.pause();
        beat();
        // All that `remove` stores before it reaches the queue.
        repos.ticketsRepo.recordRemoval(ticketId, iris);
        await restart();
        expect(asked).toEqual([]);
        expect(repos.scheduleItemsRepo.getById(itemId)?.status).toBe('scheduled');
      });

      it('does not get it again once they have started on it', async () => {
        beat();
        await settle();
        expect(asked).toHaveLength(1);
        await remove();
        expect(wakeups()).toEqual([]);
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

  describe('a ticket given to somebody else', () => {
    let ticketId: string;
    beforeEach(async () => {
      orchestrator.pause();
      ({ ticketId } = await handlers.ticketsCreate({
        companyId,
        title: 'Report',
        description: 'Send it to the printer.',
        assigneeId: omar,
      }));
    });
    const give = (assigneeId: string) => handlers.ticketsAssign({ ticketId, assigneeId });
    const goOn = async () => {
      orchestrator.resume();
      await settle();
    };

    it.each([
      ['at once', goOn],
      ['after a restart', () => restart()],
    ])('starts only the person who has it now, %s', async (_when, start) => {
      await give(iris);
      await start();
      expect(asked).toEqual([{ name: 'Iris', lastRead: 'Ticket reassigned to Iris (Iris).' }]);
    });

    it('starts only them when the app closed before the queue heard of it', async () => {
      repos.ticketsRepo.assign(ticketId, iris);
      await restart();
      expect(asked).toEqual([]);
    });

    it('starts the first person once when it comes back to them', async () => {
      await give(iris);
      await give(omar);
      await goOn();
      expect(asked).toEqual([{ name: 'Omar', lastRead: 'Ticket reassigned to Omar (Omar).' }]);
    });

    it('still asks the first person what a comment asks, and says nothing was called off', async () => {
      await handlers.ticketsAddComment({ ticketId, content: 'Any news?' });
      await give(iris);
      await goOn();
      expect(asked).toEqual([
        { name: 'Omar', lastRead: 'Any news?' },
        { name: 'Iris', lastRead: 'Ticket reassigned to Iris (Iris).' },
      ]);
      const threadId = String(repos.ticketsRepo.getById(ticketId)?.threadId);
      const said = repos.messagesRepo.listByThread(threadId).map(({ content }) => content);
      expect(said.join()).not.toContain('called off');
    });
  });

  describe('a ticket that is finished', () => {
    let ticketId: string;
    let threadId: string;

    beforeEach(async () => {
      ({ ticketId } = await handlers.ticketsCreate({
        companyId,
        title: 'Report',
        assigneeId: omar,
      }));
      await settle();
      threadId = String(repos.ticketsRepo.getById(ticketId)?.threadId);
      asked = [];
      preparations = 0;
    });
    const comment = (content: string) => handlers.ticketsAddComment({ ticketId, content });
    const goOn = async () => {
      orchestrator.resume();
      await settle();
    };

    describe.each([
      [
        'with its buttons',
        () => handlers.ticketsClose({ ticketId }),
        () => handlers.ticketsReopen({ ticketId }),
      ],
      [
        'on the board',
        () => handlers.ticketsUpdate({ ticketId, status: 'done' }),
        () => handlers.ticketsUpdate({ ticketId, status: 'open' }),
      ],
    ])('and taken up again %s', (_how, close, reopen) => {
      it('does not go on with what waited before', async () => {
        orchestrator.pause();
        await comment('Any news?');
        await close();
        expect(repos.turnRequestsRepo.list()).toEqual([]);
        await reopen();
        await goOn();
        expect(asked).toEqual([]);
        await comment('Start again.');
        await settle();
        expect(asked).toEqual([{ name: 'Omar', lastRead: 'Start again.' }]);
      });

      it('does not go on with what was being prepared', async () => {
        let open = (): void => undefined;
        gate = new Promise((resolve) => {
          open = resolve;
        });
        await comment('Any news?');
        await vi.waitFor(() => expect(preparations).toBe(1));
        await close();
        await reopen();
        open();
        await settle();
        expect(asked).toEqual([]);
      });

      it('lets a reply end that had begun, and starts nothing that waited for it', async () => {
        let end = (): void => undefined;
        answering = new Promise((resolve) => {
          end = resolve;
        });
        await comment('Any news?');
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        await comment('And now?');
        await close();
        await reopen();
        end();
        await settle();
        expect(asked.map(({ lastRead }) => lastRead)).toEqual(['Any news?']);
        expect(repos.messagesRepo.listByThread(threadId).at(-1)?.content).toBe('And now?');
        expect(repos.runsRepo.listByEmployee(omar).map(({ status }) => status)).toEqual([
          'success',
          'success',
        ]);
      });
    });

    it('is not worked on by the scan that had found it', async () => {
      const { ticketId: found } = await handlers.ticketsCreate({ companyId, title: 'Found' });
      const scan = repos.threadsRepo.create({ companyId, kind: 'proactive', createdBy: iris });
      const userMessageId = repos.messagesRepo.append({
        threadId: scan,
        authorId: 'system',
        authorKind: 'system',
        content: 'Work on it.',
      });
      orchestrator.pause();
      void orchestrator.enqueueChat({
        threadId: scan,
        employeeId: iris,
        userMessageId,
        source: { kind: 'work-scan', ticketId: found },
      });
      await handlers.ticketsClose({ ticketId: found });
      await handlers.ticketsReopen({ ticketId: found });
      await goOn();
      expect(asked).toEqual([]);
    });

    it('leaves what waits in other conversations alone', async () => {
      orchestrator.pause();
      await handlers.chatSend({ threadId: AUTO_THREAD_ID, employeeId: omar, content: 'Hello' });
      await handlers.ticketsClose({ ticketId });
      await goOn();
      expect(asked).toEqual([{ name: 'Omar', lastRead: 'Hello' }]);
    });
  });

  describe('words that change while they wait', () => {
    const lastRead = () => asked.map((turn) => turn.lastRead);
    const inChat = () =>
      repos.threadsRepo
        .listByCompany(companyId)
        .flatMap(({ id }) => repos.messagesRepo.listByThread(id))
        .map(({ content }) => content)
        .join();
    const holdPreparation = () => {
      let open = (): void => undefined;
      gate = new Promise((resolve) => {
        open = resolve;
      });
      return () => {
        gate = undefined;
        open();
      };
    };

    describe('in the schedule', () => {
      let itemId: string;
      const begin = () =>
        startScheduledWork(
          { ...repos, bus, orchestrator, runInTransaction },
          wakeupOf(itemId),
          () => repos.scheduleItemsRepo.update(itemId, { wakeupRequestId: null }),
        );
      const correct = () =>
        handlers.scheduleUpdate({ scheduleItemId: itemId, description: 'Do not print.' });

      beforeEach(async () => {
        ({ scheduleItemId: itemId } = await handlers.scheduleCreate({
          companyId,
          title: 'Weekly numbers',
          description: 'Send to the printer.',
          startsAt: Date.now(),
          assigneeId: iris,
        }));
      });

      it('are read as they are when the turn starts, also after a restart', async () => {
        orchestrator.pause();
        begin();
        await correct();
        await restart();
        expect(lastRead()).toEqual([expect.stringContaining('Do not print.')]);
        expect(inChat()).toContain('Do not print.');
        expect(`${lastRead().join()}${inChat()}`).not.toContain('printer');
      });

      it('are read as they are when they change while the prompt is prepared', async () => {
        const open = holdPreparation();
        begin();
        await vi.waitFor(() => expect(preparations).toBe(1));
        await correct();
        open();
        await settle();
        expect(lastRead()).toEqual([expect.stringContaining('Do not print.')]);
      });

      it('do not start the work again once it has begun', async () => {
        begin();
        await settle();
        await correct();
        await handlers.scheduleUpdate({ scheduleItemId: itemId, ticketId: null });
        await settle();
        expect(asked).toHaveLength(1);
        expect(repos.scheduleItemsRepo.getById(itemId)?.wakeupRequestId).toBeNull();
      });

      it('follow the entry to another ticket', async () => {
        orchestrator.pause();
        begin();
        const { ticketId } = await handlers.ticketsCreate({ companyId, title: 'Report' });
        await handlers.scheduleUpdate({ scheduleItemId: itemId, ticketId });
        expect(repos.turnRequestsRepo.list()).toEqual([]);
        const { wakeupRequestId } = repos.scheduleItemsRepo.getById(itemId) ?? {};
        expect(repos.agentWakeupRequestsRepo.getById(String(wakeupRequestId))).toMatchObject({
          status: 'pending',
          agentId: iris,
        });
      });
    });

    describe('in a ticket', () => {
      it.each([
        ['paused', undefined],
        ['being prepared', holdPreparation],
      ])('are read as they are now when it was %s', async (_state, hold) => {
        const open = hold?.() ?? (() => orchestrator.resume());
        if (!hold) orchestrator.pause();
        const { ticketId } = await handlers.ticketsCreate({
          companyId,
          title: 'Report',
          description: 'Send to the printer.',
          assigneeId: iris,
        });
        if (hold) await vi.waitFor(() => expect(preparations).toBe(1));
        await handlers.ticketsUpdate({ ticketId, title: 'Paper', description: 'Do not print.' });
        open();
        await settle();
        expect(lastRead()).toEqual(['**Ticket: Paper**\n\nDo not print.']);
        expect(inChat()).not.toContain('printer');
      });

      it('are read as they are now by whoever has it by then', async () => {
        orchestrator.pause();
        const { ticketId } = await handlers.ticketsCreate({
          companyId,
          title: 'Report',
          description: 'Send to the printer.',
          assigneeId: omar,
        });
        await handlers.ticketsAssign({ ticketId, assigneeId: iris });
        await handlers.ticketsUpdate({ ticketId, description: 'Do not print.' });
        orchestrator.resume();
        await settle();
        expect(lastRead()).toEqual(['Ticket reassigned to Iris (Iris).']);
        expect(inChat()).toContain('**Ticket: Report**\n\nDo not print.');
        expect(inChat()).not.toContain('printer');
      });

      it.each([
        [
          'finished and taken up again',
          async (ticketId: string) => {
            await handlers.ticketsClose({ ticketId });
            await handlers.ticketsReopen({ ticketId });
          },
        ],
        [
          'stopped',
          async (ticketId: string) => {
            orchestrator.stopThread(String(repos.ticketsRepo.getById(ticketId)?.threadId));
          },
        ],
      ])('are read as they are now after it was %s before anybody began', async (_how, end) => {
        orchestrator.pause();
        const { ticketId } = await handlers.ticketsCreate({
          companyId,
          title: 'Report',
          description: 'Send to the printer.',
          assigneeId: omar,
        });
        await end(ticketId);
        await handlers.ticketsUpdate({ ticketId, description: 'Do not print.' });
        await handlers.ticketsAddComment({ ticketId, content: 'Please start.' });
        orchestrator.resume();
        await settle();
        expect(lastRead()).toEqual(['Please start.']);
        expect(inChat()).toContain('**Ticket: Report**\n\nDo not print.');
        expect(inChat()).not.toContain('printer');
      });

      it('stay as a person wrote them, also when they look like those of a ticket', async () => {
        const { ticketId } = await handlers.ticketsCreate({ companyId, title: 'Report' });
        const content = '**Ticket: 12** is the one I mean.';
        await handlers.ticketsAddComment({ ticketId, content });
        await handlers.ticketsAssign({ ticketId, assigneeId: iris });
        await settle();
        expect(asked).toHaveLength(1);
        const { messages, openingMessageId } = await handlers.ticketsGet({ ticketId });
        expect(messages[0]?.content).toBe(content);
        expect(openingMessageId).toBeNull();
      });

      it('say which message is the ticket itself', async () => {
        const { ticketId } = await handlers.ticketsCreate({
          companyId,
          title: 'Report',
          assigneeId: iris,
        });
        await settle();
        const { messages, openingMessageId } = await handlers.ticketsGet({ ticketId });
        expect(openingMessageId).toBe(messages[0]?.id);
      });

      it('are read as they are now when a colleague handed it over and it went on to another', async () => {
        orchestrator.pause();
        await createColleagueAssignment({ ...repos, bus, runInTransaction })({
          companyId,
          senderEmployeeId: iris,
          recipientEmployeeId: omar,
          dmThreadId: 'dm',
          dmMessageId: 'message',
          ticketTitle: 'Report',
          message: 'Print it.',
          priority: 'medium',
          labels: [],
        });
        const ticketId = String(repos.ticketsRepo.listByCompany(companyId)[0]?.id);
        await handlers.ticketsAssign({ ticketId, assigneeId: iris });
        await handlers.ticketsUpdate({ ticketId, description: 'Shred it.' });
        orchestrator.resume();
        await settle();
        expect(asked.map(({ name }) => name)).toEqual(['Iris']);
        expect(inChat()).toContain('Delegated by Iris: **Report**\n\nShred it.');
        expect(inChat()).not.toContain('Print it.');
      });

      it('stay as somebody read them once they have answered', async () => {
        const { ticketId } = await handlers.ticketsCreate({
          companyId,
          title: 'Report',
          description: 'Send to the printer.',
          assigneeId: omar,
        });
        await settle();
        await handlers.ticketsUpdate({ ticketId, description: 'Do not print.' });
        await handlers.ticketsAssign({ ticketId, assigneeId: iris });
        await settle();
        expect(inChat()).toContain('Send to the printer.');
      });

      it('are read as they are now by a colleague it was handed to', async () => {
        const threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: iris });
        const ticketId = repos.ticketsRepo.create({
          companyId,
          title: 'Report',
          description: 'Delegated from Iris to Omar via agent-to-agent chat.\n\nPrint it.',
          assigneeId: omar,
          reporterId: iris,
          reporterKind: 'employee',
          threadId,
        });
        const triggerMessageId = repos.messagesRepo.append({
          threadId,
          authorId: iris,
          authorKind: 'employee',
          content: 'Delegated by Iris: **Report**\n\nPrint it.',
        });
        orchestrator.pause();
        void orchestrator.enqueueAgentReply({
          threadId,
          employeeId: omar,
          triggerMessageId,
          source: { kind: 'delegation', ticketId },
        });
        await handlers.ticketsUpdate({ ticketId, description: 'Do not print.' });
        orchestrator.resume();
        await settle();
        expect(lastRead()).toEqual([
          expect.stringMatching(
            /^Delegated by Iris: \*\*Report\*\*\n\nDo not print\.\n\nBegin work/,
          ),
        ]);
      });
    });
  });

  describe('something said on a ticket', () => {
    let ticketId: string;
    let before: string[];
    const said = () => {
      const threadId = repos.ticketsRepo.getById(ticketId)?.threadId;
      return threadId ? repos.messagesRepo.listByThread(threadId).map((row) => row.content) : [];
    };
    /** The queue cannot be written for this person, like on a full disk. */
    const breakQueueFor = (employeeId: string) =>
      ctx.raw.run(`CREATE TRIGGER broken BEFORE INSERT ON turn_requests
        WHEN NEW.employee_id = '${employeeId}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);

    beforeEach(async () => {
      ({ ticketId } = await handlers.ticketsCreate({
        companyId,
        title: 'Report',
        assigneeId: omar,
      }));
      await handlers.ticketsAddParticipant({ ticketId, employeeId: iris });
      await settle();
      asked = [];
      before = said();
    });

    it('is not taken on when one of those it asks cannot be asked', async () => {
      const comment = () => handlers.ticketsAddComment({ ticketId, content: 'Any news?' });
      orchestrator.pause();
      breakQueueFor(iris);
      await expect(comment()).rejects.toThrow('disk full');
      expect(said()).toEqual(before);
      expect(repos.turnRequestsRepo.list()).toEqual([]);

      ctx.raw.run('DROP TRIGGER broken');
      await comment();
      await restart();
      expect(asked).toEqual([
        { name: 'Omar', lastRead: 'Any news?' },
        { name: 'Iris', lastRead: 'Any news?' },
      ]);
    });

    it('is not taken on when it gives the ticket to somebody', async () => {
      breakQueueFor(iris);
      await expect(handlers.ticketsAssign({ ticketId, assigneeId: iris })).rejects.toThrow(
        'disk full',
      );
      expect(said()).toEqual(before);
      expect(repos.ticketsRepo.getById(ticketId)?.assigneeId).toBe(omar);
    });

    it('is not taken on when it adds somebody', async () => {
      await handlers.ticketsRemoveParticipant({ ticketId, employeeId: iris });
      before = said();
      breakQueueFor(iris);
      await expect(handlers.ticketsAddParticipant({ ticketId, employeeId: iris })).rejects.toThrow(
        'disk full',
      );
      expect(said()).toEqual(before);
      expect(repos.ticketsRepo.wasRemoved(ticketId, iris)).toBe(true);
    });

    it('leaves no ticket behind when a new one cannot be started', async () => {
      breakQueueFor(iris);
      const count = repos.ticketsRepo.listByCompany(companyId).length;
      await expect(
        handlers.ticketsCreate({ companyId, title: 'Second', assigneeId: iris }),
      ).rejects.toThrow('disk full');
      expect(repos.ticketsRepo.listByCompany(companyId)).toHaveLength(count);
    });
  });
});
