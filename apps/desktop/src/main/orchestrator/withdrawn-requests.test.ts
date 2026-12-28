/**
 * What is not to be done any more. The chat goes on showing it, but no later turn may
 * read it: next to the new message it would look like something still to do.
 */

import type { ProviderStreamFn } from '@team-x/provider-router';
import type { TokenDeltaPayload } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createGoalsRepo } from '../db/repos/goals.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createProjectsRepo } from '../db/repos/projects.js';
import { createRunCheckpointsRepo } from '../db/repos/run-checkpoints.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createScheduleItemsRepo } from '../db/repos/schedule-items.js';
import { createThreadDigestsRepo } from '../db/repos/thread-digests.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { type TicketRow, createTicketsRepo } from '../db/repos/tickets.js';
import { type TurnSource, createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createContextAssemblerService } from '../services/context-assembler-service.js';
import { createContextPackerService } from '../services/context-packer-service.js';
import { createRunCheckpointService } from '../services/run-checkpoint-service.js';
import { createThreadDigestService } from '../services/thread-digest-service.js';

import type { BuildOrchestratorOptions } from './contracts.js';
import { createEventBus } from './event-bus.js';
import { startTurn } from './start-turn.js';
import { describeScheduledWork, describeTicket } from './turn-instruction.js';

import { type Orchestrator, buildOrchestrator } from './index.js';

const OLD = 'Send the attached report to the team.';
const NEW = 'What time is it?';

type Budgets = NonNullable<BuildOrchestratorOptions['budgetGovernance']>;
type Admission = Awaited<ReturnType<NonNullable<Budgets['assertExecutionAllowed']>>>;

const ASK_FIRST: Admission = {
  allowed: false,
  policy: null,
  reason: 'Ask first',
  approvalItem: { id: 'approval-1', status: 'pending' },
};

describe.each([
  ['the whole conversation', false],
  ['a packed conversation', true],
])('a request that was called off, with %s', (_name, isPacked) => {
  let ctx: TestDbHandle;
  let repos: ReturnType<typeof createRepos>;
  let orchestrator: Orchestrator;
  let assembler: ReturnType<typeof createContextAssemblerService>;
  let checkpoints: ReturnType<typeof createRunCheckpointService>;
  let companyId: string;
  let iris: string;
  let dm: string;
  /** All that each call of the model could read. */
  let read: string[];
  /** The conversation alone, without the system prompt and what it reports of the workspace. */
  let conversations: string[];
  let answer: ProviderStreamFn;
  let admission: Admission;
  /** Those whose own budget wants to be asked first. */
  let blocked: Set<string>;
  /** The words the person has seen arrive. */
  let arrived: string;

  const createRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    projectsRepo: createProjectsRepo(ctx.db),
    goalsRepo: createGoalsRepo(ctx.db),
    runsRepo: createRunsRepo(ctx.db),
    scheduleItemsRepo: createScheduleItemsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
  });
  const say = (text: string): ProviderStreamFn =>
    async function* () {
      yield { delta: text };
      yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
    };
  /** Goes on until it is stopped. */
  const hang = (...first: Array<{ delta: string }>): ProviderStreamFn =>
    async function* ({ signal }) {
      yield* first;
      await new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    };

  beforeEach(async () => {
    ctx = await makeTestDb();
    repos = createRepos();
    companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    iris = hire('Iris');
    dm = repos.threadsRepo.getOrCreateDmThread({
      companyId,
      employeeId: iris,
      userId: HUMAN_USER_ID,
    });
    read = [];
    conversations = [];
    arrived = '';
    answer = say('Done.');
    admission = { allowed: true, policy: null, reason: null, approvalItem: null };
    blocked = new Set();
    checkpoints = createRunCheckpointService({
      runCheckpointsRepo: createRunCheckpointsRepo(ctx.db),
    });
    const threadDigestService = createThreadDigestService({
      threadDigestsRepo: createThreadDigestsRepo(ctx.db),
      messagesRepo: repos.messagesRepo,
    });
    assembler = createContextAssemblerService({
      readTicketFiles: async () => null,
      ...repos,
      threadDigestService,
      runCheckpointService: checkpoints,
    });
    const bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    bus.subscribe(({ type, payload }) => {
      if (type === 'token.delta') arrived += (payload as TokenDeltaPayload).delta;
    });
    orchestrator = buildOrchestrator({
      ...repos,
      bus,
      runInTransaction: (work) => ctx.db.transaction(work),
      calcCost: () => '0',
      resolveSystemPrompt: async () => 'You work here.',
      resolveProvider: async () => ({
        providerName: 'p',
        model: 'm',
        stream: (args) => {
          const conversation = args.messages.map(({ content }) => content).join('\n');
          conversations.push(conversation);
          read.push(`${args.system}\n${conversation}`);
          return answer(args);
        },
      }),
      budgetGovernance: {
        assertExecutionAllowed: async ({ employeeId }) =>
          blocked.has(String(employeeId)) ? ASK_FIRST : admission,
        recordRunSpend: async () => undefined,
      },
      slots: 1,
      runCheckpointService: checkpoints,
      ...(isPacked && {
        contextAssemblerService: assembler,
        contextPackerService: createContextPackerService(),
        threadDigestService,
      }),
    });
  });
  afterEach(async () => {
    await orchestrator.shutdown();
    ctx.close();
  });

  function hire(name: string): string {
    return repos.employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: name,
      roleMdSha: 'sha',
      level: 'ic',
      name,
      title: name,
    });
  }
  function write(threadId: string, content: string) {
    return repos.messagesRepo.append({
      threadId,
      authorId: HUMAN_USER_ID,
      authorKind: 'user',
      content,
    });
  }
  function start(threadId: string, messageId: string, employeeId = iris, source?: TurnSource) {
    const kind = threadId === dm && !source ? 'chat' : 'agent-reply';
    startTurn(
      { ...repos, orchestrator },
      { kind, companyId, employeeId, threadId, messageId, source },
    );
  }
  const ask = (content: string, threadId = dm) => start(threadId, write(threadId, content));
  const calls = (count: number) => vi.waitFor(() => expect(read).toHaveLength(count));
  /** What `iris` reads with the next message. */
  async function readNext(threadId = dm, employeeId = iris): Promise<string> {
    answer = say('Done.');
    const count = read.length;
    start(threadId, write(threadId, NEW), employeeId);
    await calls(count + 1);
    expect(read[count]).toContain(NEW);
    return read[count] ?? '';
  }
  const shown = (threadId = dm) =>
    repos.messagesRepo.listByThread(threadId).map(({ content }) => content);

  it('is not read after it was stopped while it waited', async () => {
    orchestrator.pause();
    ask(OLD);
    expect(orchestrator.stopThread(dm)).toBe(true);
    orchestrator.resume();
    expect(await readNext()).not.toContain(OLD);
    expect(shown()).toContain(OLD);
  });

  it('is found without reading the conversation again for each one that waits', async () => {
    orchestrator.pause();
    const reads = vi.spyOn(repos.messagesRepo, 'listByThread');
    for (let i = 0; i < 10; i++) ask(`Question ${i}`);
    orchestrator.resume();
    await calls(10);
    // A few times for each turn, however many wait behind it.
    expect(reads.mock.calls.length).toBeLessThanOrEqual(40);
  });

  it('is not read after its workspace was archived and brought back', async () => {
    orchestrator.pause();
    ask(OLD);
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    repos.companiesRepo.archive(companyId);
    orchestrator.dropQueuedTurns(companyId);
    await vi.waitFor(() => expect(report).toHaveBeenCalled());
    repos.companiesRepo.restore(companyId);
    orchestrator.resume();
    expect(await readNext()).not.toContain(OLD);
    report.mockRestore();
  });

  it('is not read after it was stopped before the first word of the reply', async () => {
    answer = hang();
    ask(OLD);
    await calls(1);
    orchestrator.stopThread(dm);
    await vi.waitFor(() => expect(orchestrator.isReplying(dm)).toBe(false));
    expect(await readNext()).not.toContain(OLD);
    const objectives = checkpoints
      .listByThread({ companyId, threadId: dm })
      .map(({ objective }) => objective);
    expect(objectives).not.toContain(OLD);
  });

  it('is read together with the part of the reply that was written', async () => {
    answer = hang({ delta: 'I am sending it' });
    ask(OLD);
    await vi.waitFor(() => expect(arrived).toBe('I am sending it'));
    orchestrator.stopThread(dm);
    const next = await readNext();
    expect(next).toContain(OLD);
    expect(next).toContain('I am sending it');
  });

  it('is read after a failure, which the person may want to try again', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answer = async function* () {
      yield* [];
      throw new Error('no credit');
    };
    ask(OLD);
    await vi.waitFor(() => expect(report).toHaveBeenCalled());
    expect(await readNext()).toContain(OLD);
    report.mockRestore();
  });

  it('leaves nothing behind that waited for an approval', async () => {
    const waiting = { id: 'approval-1', status: 'pending' as const };
    admission = { allowed: false, policy: null, reason: 'Ask first', approvalItem: waiting };
    ask(OLD);
    await vi.waitFor(() =>
      expect(checkpoints.getLatest({ companyId, threadId: dm })?.objective).toBe(OLD),
    );
    orchestrator.stopThread(dm);
    expect(checkpoints.listByThread({ companyId, threadId: dm })).toEqual([]);
    admission = { allowed: true, policy: null, reason: null, approvalItem: null };
    expect(await readNext()).not.toContain(OLD);
  });

  it('is not read any more once it was corrected while it waited for an approval', async () => {
    const waiting = { id: 'approval-1', status: 'pending' as const };
    admission = { allowed: false, policy: null, reason: 'Ask first', approvalItem: waiting };
    const startsAt = Date.now();
    const scheduleItemId = repos.scheduleItemsRepo.create({
      companyId,
      title: OLD,
      startsAt,
      assigneeId: iris,
      createdById: HUMAN_USER_ID,
    });
    const objective = () => checkpoints.getLatest({ companyId, threadId: dm })?.objective;
    start(dm, write(dm, describeScheduledWork({ title: OLD, description: '' })), iris, {
      kind: 'schedule',
      scheduleItemId,
      startsAt,
    });
    await vi.waitFor(() => expect(objective()).toContain(OLD));

    repos.scheduleItemsRepo.update(scheduleItemId, { title: NEW });
    admission = { allowed: true, policy: null, reason: null, approvalItem: null };
    orchestrator.retryHeldTurns();
    await calls(1);
    expect(read[0]).toContain(NEW);
    expect(read[0]).not.toContain(OLD);
    expect(objective()).toContain(NEW);
  });

  it('takes the note about a cancelled schedule entry with it', async () => {
    const startsAt = Date.now();
    const scheduleItemId = repos.scheduleItemsRepo.create({
      companyId,
      title: OLD,
      startsAt,
      assigneeId: iris,
      createdById: HUMAN_USER_ID,
    });
    orchestrator.pause();
    start(dm, write(dm, OLD), iris, { kind: 'schedule', scheduleItemId, startsAt });
    orchestrator.callOff({ scheduleItemId });
    orchestrator.resume();
    const next = await readNext();
    expect(next).not.toContain(OLD);
    expect(next).not.toContain('called off');
    expect(shown().join()).toContain('called off');
  });

  it('is read again once somebody asks for it again', async () => {
    orchestrator.pause();
    const messageId = write(dm, OLD);
    start(dm, messageId);
    orchestrator.stopThread(dm);
    orchestrator.resume();
    start(dm, messageId);
    await calls(1);
    expect(read[0]).toContain(OLD);
    expect(await readNext()).toContain(OLD);
  });

  it('is not in the context that Memory shows either', async () => {
    orchestrator.pause();
    ask(OLD);
    orchestrator.stopThread(dm);
    const { recentTurns } = await assembler.assembleThreadContext({ companyId, threadId: dm });
    expect(recentTurns.map(({ content }) => content)).not.toContain(OLD);
  });

  describe('in the conversation of a ticket', () => {
    let omar: string;
    let threadId: string;
    let ticketId: string;

    beforeEach(() => {
      omar = hire('Omar');
      ticketId = repos.ticketsRepo.create({
        companyId,
        title: 'Report',
        assigneeId: iris,
        reporterId: HUMAN_USER_ID,
      });
      threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: HUMAN_USER_ID });
      repos.ticketsRepo.setThreadId(ticketId, threadId);
    });

    it('is still read by somebody who answered it', async () => {
      const messageId = write(threadId, OLD);
      start(threadId, messageId);
      await vi.waitFor(() => expect(shown(threadId)).toContain('Done.'));
      orchestrator.pause();
      start(threadId, messageId, omar);
      orchestrator.stopThread(threadId);
      orchestrator.resume();
      expect(await readNext(threadId, iris)).toContain(OLD);
      // The record of what Iris did for it is for everybody on the ticket.
      await readNext(threadId, omar);
      expect(conversations.at(-1)).not.toContain(OLD);
    });

    it('is read by nobody once everybody who was asked has been stopped', async () => {
      const messageId = write(threadId, OLD);
      orchestrator.pause();
      start(threadId, messageId, iris);
      start(threadId, messageId, omar);
      orchestrator.stopThread(threadId);
      orchestrator.resume();
      expect(await readNext(threadId, hire('Zoe'))).not.toContain(OLD);
    });

    /** Asks somebody for scheduled work on the ticket. Returns the id of the entry. */
    function plan(assigneeId: string, title: string): string {
      const startsAt = Date.now();
      const scheduleItemId = repos.scheduleItemsRepo.create({
        companyId,
        title,
        startsAt,
        assigneeId,
        ticketId,
        createdById: HUMAN_USER_ID,
      });
      const words = describeScheduledWork({ title, description: '' });
      start(threadId, write(threadId, words), assigneeId, {
        kind: 'schedule',
        scheduleItemId,
        startsAt,
      });
      return scheduleItemId;
    }
    const objectives = () =>
      checkpoints
        .listByThread({ companyId, threadId })
        .filter(({ checkpointKind }) => checkpointKind === 'approval-blocked')
        .map(({ employeeId, objective }) => ({ employeeId, objective }));

    it('is in no prompt of somebody else while its budget waits for an approval', async () => {
      blocked.add(iris);
      plan(iris, OLD);
      await vi.waitFor(() => expect(objectives()).toHaveLength(1));
      plan(omar, NEW);
      await calls(1);
      expect(read[0]).toContain(NEW);
      expect(read[0]).not.toContain(OLD);
      expect(read[0]).not.toContain('could not start');
    });

    it('is read by nobody once it is called off, whatever was said below it', async () => {
      blocked.add(iris);
      const entry = plan(iris, OLD);
      await vi.waitFor(() => expect(objectives()).toHaveLength(1));
      // Omar never saw what Iris was asked, so this is no answer to it.
      plan(omar, NEW);
      await vi.waitFor(() => expect(shown(threadId)).toContain('Done.'));
      orchestrator.callOff({ scheduleItemId: entry });
      expect(await readNext(threadId, omar)).not.toContain(OLD);
      expect(await readNext(threadId, hire('Zoe'))).not.toContain(OLD);
    });

    it('is corrected by itself when somebody else was asked the same in the same words', async () => {
      blocked.add(iris).add(omar);
      const entry = plan(iris, OLD);
      plan(omar, OLD);
      await vi.waitFor(() => expect(objectives()).toHaveLength(2));
      repos.scheduleItemsRepo.update(entry, { title: NEW });
      blocked.delete(iris);
      orchestrator.retryHeldTurns();
      await calls(1);
      expect(objectives()).toEqual(
        expect.arrayContaining([
          { employeeId: iris, objective: expect.stringContaining(NEW) },
          { employeeId: omar, objective: expect.stringContaining(OLD) },
        ]),
      );
    });

    it('leaves what the same person was asked besides it when it is called off', async () => {
      blocked.add(iris);
      const entry = plan(iris, OLD);
      plan(iris, NEW);
      await vi.waitFor(() => expect(objectives()).toHaveLength(2));
      orchestrator.callOff({ scheduleItemId: entry });
      expect(objectives()).toEqual([{ employeeId: iris, objective: expect.stringContaining(NEW) }]);
    });

    it('is not read while it waits for somebody else whom the schedule asks', async () => {
      orchestrator.pause();
      plan(iris, NEW);
      plan(omar, OLD);
      orchestrator.resume();
      await calls(2);
      expect(conversations[0]).toContain(NEW);
      expect(conversations[0]).not.toContain(OLD);
      expect(conversations[1]).toContain(OLD);
    });

    it('is read as it is now while it waits for somebody else who has the ticket', async () => {
      const reword = (description: string) => repos.ticketsRepo.update(ticketId, { description });
      reword(OLD);
      const ticket = () => repos.ticketsRepo.getById(ticketId) as TicketRow;
      const opening = write(threadId, describeTicket(ticket()));
      orchestrator.pause();
      start(threadId, write(threadId, 'Any news?'), omar);
      start(threadId, opening, iris, { kind: 'assignment', ticketId });
      reword(NEW);
      orchestrator.resume();
      await calls(2);
      expect(conversations[0]).toContain('Any news?');
      expect(conversations[0]).toContain(describeTicket(ticket()));
      expect(conversations[0]).not.toContain(OLD);
    });

    it('stays when it is the ticket itself, which is still theirs to do', async () => {
      orchestrator.pause();
      start(threadId, write(threadId, OLD), iris, { kind: 'assignment', ticketId });
      orchestrator.stopThread(threadId);
      orchestrator.resume();
      expect(await readNext(threadId)).toContain(OLD);
    });
  });
});
