/**
 * What can happen between asking for a turn and its call to the model. A turn
 * waits in the queue, and then for its prompt and its context. Whatever rules it
 * out by then must do so without a call, and the next start must not ask again.
 */

import type { DashboardEvent } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recoverQueuedTurns } from '../boot/queued-turns.js';
import { HUMAN_USER_ID } from '../db/human-user.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { createEventBus } from './event-bus.js';

import { type Orchestrator, buildOrchestrator } from './index.js';

const nextCycle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('a turn before it starts', () => {
  let ctx: TestDbHandle;
  let repos: ReturnType<typeof createRepos>;
  let events: DashboardEvent[];
  let orchestrator: Orchestrator;
  let companyId: string;
  let iris: string;
  let ticketId: string;
  let threadId: string;
  let modelCalls: number;
  /** What the turn waits for, once a test holds it there. */
  let gates: { prompt?: Promise<void>; context?: Promise<void>; reply?: Promise<void> };
  let reached: string[];
  let build: (options?: { shutdownGraceMs: number }) => Orchestrator;

  const createRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    runsRepo: createRunsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
  });

  beforeEach(async () => {
    ctx = await makeTestDb();
    repos = createRepos();
    companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    iris = repos.employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'iris',
      roleMdSha: 'sha',
      level: 'ic',
      name: 'Iris',
      title: 'Analyst',
    });
    threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: iris });
    ticketId = repos.ticketsRepo.create({
      companyId,
      title: 'Report',
      assigneeId: iris,
      reporterId: HUMAN_USER_ID,
      threadId,
    });
    modelCalls = 0;
    gates = {};
    reached = [];
    events = [];
    const bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    bus.subscribe((event) => events.push(event));
    build = ({ shutdownGraceMs } = { shutdownGraceMs: 1 }) =>
      buildOrchestrator({
        ...repos,
        bus,
        calcCost: () => '0',
        resolveSystemPrompt: async () => {
          reached.push('prompt');
          await gates.prompt;
          return 'system';
        },
        contextAssemblerService: {
          assembleThreadContext: async (input) => {
            reached.push('context');
            await gates.context;
            return { ...input, generatedAt: 1, recentTurns: [], blocks: [], retrievalQueries: [] };
          },
        },
        contextPackerService: {
          packContext: ({ context }) => ({
            ...context,
            targetTokenBudget: 100,
            usedTokens: 1,
            recentTurnTokens: 1,
            blockTokens: 0,
            retrievalTokens: 0,
            packedTurns: [],
            systemAddendum: '',
            includedBlocks: [],
            droppedBlocks: [],
            resumeOrigin: null,
          }),
        },
        resolveProvider: async () => ({
          providerName: 'p',
          model: 'm',
          stream: async function* ({ signal }) {
            modelCalls += 1;
            yield { delta: 'Done.' };
            const stopped = new Promise((_resolve, reject) => {
              signal?.addEventListener('abort', () => reject(signal.reason));
            });
            await Promise.race([gates.reply, stopped]);
            yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
          },
        }),
        runInTransaction: (work) => ctx.db.transaction(work),
        slots: 4,
        shutdownGraceMs,
      });
    orchestrator = build();
  });
  afterEach(async () => {
    await orchestrator.shutdown();
    ctx.close();
  });

  /** Settles to why the turn did not go through, or null. */
  function ask(content = 'Write the report'): Promise<Error | null> {
    const userMessageId = repos.messagesRepo.append({
      threadId,
      authorId: HUMAN_USER_ID,
      authorKind: 'user',
      content,
    });
    return orchestrator
      .enqueueChat({ threadId, employeeId: iris, userMessageId })
      .then(() => null)
      .catch((err: Error) => err);
  }

  const expectNoTrace = () => {
    expect(modelCalls).toBe(0);
    expect(repos.runsRepo.listByEmployee(iris)).toEqual([]);
    expect(repos.turnRequestsRepo.list()).toEqual([]);
  };
  const failures = () =>
    events
      .filter(({ type }) => type === 'work.failed')
      .map(({ payload }) => (payload as { error: string }).error);

  describe.each(['prompt', 'context'] as const)('while its %s is prepared', (step) => {
    let open: () => void;
    let outcome: Promise<Error | null>;

    beforeEach(async () => {
      gates[step] = new Promise((resolve) => {
        open = resolve;
      });
      outcome = ask();
      await vi.waitFor(() => expect(reached.at(-1)).toBe(step));
    });

    it('does not start once its workspace is archived, and says so', async () => {
      repos.companiesRepo.archive(companyId);
      orchestrator.dropQueuedTurns(companyId);
      open();
      expect((await outcome)?.message).toContain('the workspace was archived');
      expectNoTrace();
      expect(failures()).toEqual([expect.stringContaining('the workspace was archived')]);
    });

    it('does not start once its employee has left', async () => {
      repos.employeesRepo.fire(iris);
      open();
      const reason = 'Not answered, because Iris no longer works here.';
      expect((await outcome)?.message).toBe(reason);
      expectNoTrace();
      expect(failures()).toEqual([reason]);
    });

    it('does not start once its ticket is closed, which is no failure', async () => {
      repos.ticketsRepo.close(ticketId);
      open();
      expect(await outcome).toBeNull();
      expectNoTrace();
      expect(failures()).toEqual([]);
    });

    it('is given up without a failure when it is stopped, and the next one goes on', async () => {
      const second = ask('Book the room');
      expect(orchestrator.stopThread(threadId)).toBe(true);
      expect(orchestrator.listWaiting(threadId)).toHaveLength(1);
      expect(modelCalls).toBe(0);
      gates = {};
      open();
      expect((await outcome)?.name).toBe('AbortError');
      expect(await second).toBeNull();
      expect(modelCalls).toBe(1);
      expect(repos.runsRepo.listByEmployee(iris)).toHaveLength(1);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
      expect(failures()).toEqual([]);
    });

    /** What the next start finds, with nothing left that holds a turn up. */
    async function restart(): Promise<void> {
      gates = {};
      await orchestrator.shutdown();
      orchestrator = build();
      recoverQueuedTurns({ ...repos, bus: orchestrator.bus, orchestrator });
      for (let i = 0; i < 20; i++) await nextCycle();
    }

    it('stays stopped although its preparation never ends, also over a restart', async () => {
      expect(orchestrator.stopThread(threadId)).toBe(true);

      expect(repos.turnRequestsRepo.list()).toEqual([]);
      expect(orchestrator.listWaiting(threadId)).toEqual([]);
      expect((await outcome)?.name).toBe('AbortError');
      gates = {};
      expect(await ask('Book the room')).toBeNull();
      expect(modelCalls).toBe(1);

      await restart();
      expect(modelCalls).toBe(1);
    });

    it('stays dropped when its workspace is archived and restored meanwhile', async () => {
      repos.companiesRepo.archive(companyId);
      orchestrator.dropQueuedTurns(companyId);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
      repos.companiesRepo.restore(companyId);
      open();

      expect((await outcome)?.message).toContain('the workspace was archived');
      await restart();
      expectNoTrace();
      expect(failures()).toEqual([expect.stringContaining('the workspace was archived')]);
    });

    it('does not keep the app open when its preparation never ends, and is asked again', async () => {
      const closing = Date.now();
      await orchestrator.shutdown();
      expect(Date.now() - closing).toBeLessThan(1_000);
      expect((await outcome)?.name).toBe('AbortError');
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);

      await restart();
      expect(modelCalls).toBe(1);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
    });

    it('is asked for again after the next start when the app closes', async () => {
      const closing = orchestrator.shutdown();
      await new Promise((resolve) => setTimeout(resolve, 20));
      open();
      await closing;
      expect((await outcome)?.name).toBe('AbortError');
      expect(modelCalls).toBe(0);
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);
      expect(failures()).toEqual([]);
    });
  });

  it('is asked for again when it was ready while the app was already closing', async () => {
    orchestrator = build({ shutdownGraceMs: 5_000 });
    let open = (): void => undefined;
    gates.prompt = new Promise((resolve) => {
      open = resolve;
    });
    const outcome = ask();
    await vi.waitFor(() => expect(reached).toContain('prompt'));
    const closing = orchestrator.shutdown();
    open();
    await closing;
    expect((await outcome)?.name).toBe('AbortError');
    expect(modelCalls).toBe(0);
    expect(repos.turnRequestsRepo.list()).toHaveLength(1);
    expect(failures()).toEqual([]);
  });

  describe('as the conversation shows it', () => {
    const waiting = () =>
      orchestrator.listWaiting(threadId).map(({ messageId, heldBecause }) => {
        const row = repos.messagesRepo.listByThread(threadId).find(({ id }) => id === messageId);
        return [row?.content, heldBecause];
      });
    const holdAt = (step: 'prompt' | 'reply') => {
      let open = (): void => undefined;
      gates[step] = new Promise((resolve) => {
        open = resolve;
      });
      return () => open();
    };

    it('waits until its run has started, and says what it waits for', async () => {
      const open = holdAt('prompt');
      const finish = holdAt('reply');
      await orchestrator.pauseCompany(companyId, 'person');
      const first = ask('Write the report');
      const second = ask('Book the room');
      const reason = 'This workspace is paused. Iris answers when you resume it.';
      expect(waiting()).toEqual([
        ['Write the report', reason],
        ['Book the room', reason],
      ]);

      orchestrator.resumeCompany(companyId, 'person');
      await vi.waitFor(() => expect(reached).toContain('prompt'));
      expect(waiting()).toEqual([
        ['Write the report', null],
        ['Book the room', null],
      ]);

      open();
      await vi.waitFor(() => expect(modelCalls).toBe(1));
      expect(waiting()).toEqual([['Book the room', null]]);
      finish();
      await Promise.all([first, second]);
      expect(waiting()).toEqual([]);
    });

    it('waits no more once its ticket is closed, and waits again when that is reopened', async () => {
      await orchestrator.pauseCompany(companyId, 'person');
      void ask();
      repos.ticketsRepo.close(ticketId);
      expect(waiting()).toEqual([]);
      repos.ticketsRepo.reopen(ticketId);
      expect(waiting()).toHaveLength(1);
      repos.employeesRepo.fire(iris);
      expect(waiting()).toEqual([]);
    });

    it('waits no more once its ticket is closed while its prompt is prepared', async () => {
      const open = holdAt('prompt');
      const outcome = ask();
      await vi.waitFor(() => expect(reached).toContain('prompt'));
      expect(waiting()).toHaveLength(1);
      repos.ticketsRepo.close(ticketId);
      expect(waiting()).toEqual([]);
      open();
      await outcome;
    });

    it('goes on with the next message when the reply before it is stopped', async () => {
      holdAt('reply');
      const first = ask('Write the report');
      await vi.waitFor(() => expect(modelCalls).toBe(1));
      const second = ask('Book the room');

      gates = {};
      expect(orchestrator.stopThread(threadId)).toBe(true);

      expect(await first).toBeInstanceOf(Error);
      expect(await second).toBeNull();
      expect(modelCalls).toBe(2);
    });

    it('gives up everything that waits when nothing is being answered, for good', async () => {
      await orchestrator.pauseCompany(companyId, 'person');
      const asked = [ask('Write the report'), ask('Book the room')];
      expect(orchestrator.stopThread(threadId)).toBe(true);
      await Promise.all(asked);
      expect(waiting()).toEqual([]);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
      expect(orchestrator.stopThread(threadId)).toBe(false);
    });
  });

  it('counts as a reply from the moment its run is open until the run has ended', async () => {
    const isReplying: Array<[string, boolean]> = [];
    orchestrator.bus.subscribe(({ type }) => {
      if (type.startsWith('work.')) isReplying.push([type, orchestrator.isReplying(threadId)]);
    });
    expect(orchestrator.isReplying(threadId)).toBe(false);
    expect(await ask()).toBeNull();
    // A window asks again on each of these events, so the answer has to be right by then.
    expect(isReplying).toEqual([
      ['work.started', true],
      ['work.completed', false],
    ]);
    expect(orchestrator.isReplying(threadId)).toBe(false);
  });

  describe('in the direct line', () => {
    beforeEach(() => {
      threadId = repos.threadsRepo.create({ companyId, kind: 'dm', createdBy: HUMAN_USER_ID });
    });
    const said = () => repos.messagesRepo.listByThread(threadId).map(({ content }) => content);

    it('has its answer below it, also when the next message was sent before that began', async () => {
      await orchestrator.pauseCompany(companyId, 'person');
      const asked = [ask('Write the report'), ask('Book the room')];
      await nextCycle();
      orchestrator.resumeCompany(companyId, 'person');
      await Promise.all(asked);
      expect(said()).toEqual(['Write the report', 'Done.', 'Book the room', 'Done.']);
    });

    it('leaves its empty reply below it when it is given up', async () => {
      await orchestrator.pauseCompany(companyId, 'person');
      const asked = [ask('Write the report'), ask('Book the room')];
      orchestrator.stopThread(threadId);
      await Promise.all(asked);
      expect(said()).toEqual(['Write the report', '', 'Book the room', '']);
    });
  });

  describe('when the queue cannot be written', () => {
    /** Makes every such statement on the table of the queue fail, as a full disk would. */
    function failOn(statement: 'INSERT' | 'DELETE'): () => void {
      ctx.raw.run(
        `CREATE TRIGGER broken BEFORE ${statement} ON turn_requests BEGIN SELECT RAISE(ABORT, 'disk full'); END`,
      );
      return () => ctx.raw.run('DROP TRIGGER broken');
    }

    it('is not taken on, and says so', async () => {
      const repair = failOn('INSERT');
      expect((await ask())?.message).toContain('could not be saved');
      expect(orchestrator.listWaiting(threadId)).toEqual([]);
      expect(modelCalls).toBe(0);
      expect(failures()).toEqual([expect.stringContaining('could not be saved')]);

      repair();
      expect(await ask('Again')).toBeNull();
      expect(modelCalls).toBe(1);
    });

    it('leaves no run behind when it cannot be taken out of the queue', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const repair = failOn('DELETE');
      expect((await ask())?.message).toContain('disk full');

      expect(modelCalls).toBe(0);
      expect(repos.runsRepo.listByEmployee(iris)).toEqual([]);
      expect(repos.messagesRepo.listByThread(threadId)).toHaveLength(1);
      expect(repos.turnRequestsRepo.list()).toHaveLength(1);
      expect(failures()).toEqual([expect.stringContaining('disk full')]);

      repair();
      recoverQueuedTurns({ ...repos, bus: orchestrator.bus, orchestrator });
      await vi.waitFor(() => expect(repos.turnRequestsRepo.list()).toEqual([]));
      expect(modelCalls).toBe(1);
    });

    it('is not reported as stopped when that cannot be kept', async () => {
      await orchestrator.pauseCompany(companyId, 'person');
      void ask();
      const repair = failOn('DELETE');
      expect(() => orchestrator.stopThread(threadId)).toThrow('disk full');
      expect(orchestrator.listWaiting(threadId)).toHaveLength(1);
      expect(repos.messagesRepo.listByThread(threadId)).toHaveLength(1);
      repair();
      expect(orchestrator.stopThread(threadId)).toBe(true);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
    });
  });

  it('does not start when its ticket was closed while it waited', async () => {
    orchestrator.pause();
    const outcome = ask();
    repos.ticketsRepo.close(ticketId);
    orchestrator.resume();
    expect(await outcome).toBeNull();
    expectNoTrace();
    expect(failures()).toEqual([]);
  });

  it('still answers a question about a ticket that was closed before', async () => {
    repos.ticketsRepo.close(ticketId);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await ask('Where is the report?')).toBeNull();
    await nextCycle();
    expect(modelCalls).toBe(1);
  });
});
