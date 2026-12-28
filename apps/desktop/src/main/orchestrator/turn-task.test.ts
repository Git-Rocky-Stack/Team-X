/**
 * What a turn is asked to do. The model must be told which message it answers,
 * as a task of its own, whoever wrote that message and whatever came after it.
 * Runs through the real context packing and the real AI SDK, because each of
 * them decides what becomes of a message.
 */

import { makeOpenAICompatStream } from '@team-x/provider-router';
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
import { createThreadDigestsRepo } from '../db/repos/thread-digests.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createContextAssemblerService } from '../services/context-assembler-service.js';
import { createContextPackerService } from '../services/context-packer-service.js';
import { createRunCheckpointService } from '../services/run-checkpoint-service.js';
import { createThreadDigestService } from '../services/thread-digest-service.js';

import { createEventBus } from './event-bus.js';
import { startTurn } from './start-turn.js';

import { type Orchestrator, buildOrchestrator, createProactiveDispatcher } from './index.js';

interface Sent {
  role: string;
  content: string;
}

/** One answer of an OpenAI-compatible server. */
function reply(text: string, withUsage = true): Response {
  const chunk = (delta: object, finish_reason: string | null, extra: object = {}) =>
    `data: ${JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'test-model',
      choices: [{ index: 0, delta, finish_reason }],
      ...extra,
    })}\n\n`;
  const usage = { prompt_tokens: 9, completion_tokens: 2, total_tokens: 11 };
  const end = chunk({}, 'stop', withUsage ? { usage } : {});
  const body = `${chunk({ role: 'assistant', content: text }, null)}${end}data: [DONE]\n\n`;
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

describe.each([
  ['the whole conversation', null],
  ['a packed conversation', { targetTokenBudget: 1200, recentTurnLimit: 12 }],
  ['a small context limit', { targetTokenBudget: 128, recentTurnLimit: 1 }],
])('the task of a turn, with %s', (_name, memory) => {
  let ctx: TestDbHandle;
  let repos: ReturnType<typeof createRepos>;
  let bus: ReturnType<typeof createEventBus>;
  let orchestrator: Orchestrator;
  let companyId: string;
  let iris: string;
  /** What each request to the model said, without the system prompt. */
  let requests: Sent[][];
  let countsTokens: boolean;

  const createRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    projectsRepo: createProjectsRepo(ctx.db),
    goalsRepo: createGoalsRepo(ctx.db),
    runsRepo: createRunsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
  });

  beforeEach(async () => {
    ctx = await makeTestDb();
    repos = createRepos();
    companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    iris = hire('Iris');
    bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    requests = [];
    countsTokens = true;
    vi.stubGlobal('fetch', async (_url: string, init: { body?: unknown }) => {
      const { messages } = JSON.parse(String(init.body)) as { messages: Sent[] };
      requests.push(messages.filter(({ role }) => role !== 'system'));
      return reply(`Answer ${requests.length}`, countsTokens);
    });

    const runCheckpointService = createRunCheckpointService({
      runCheckpointsRepo: createRunCheckpointsRepo(ctx.db),
    });
    const threadDigestService = createThreadDigestService({
      threadDigestsRepo: createThreadDigestsRepo(ctx.db),
      messagesRepo: repos.messagesRepo,
    });
    const stream = makeOpenAICompatStream({
      apiKey: 'test-key',
      model: 'test-model',
      baseURL: 'http://localhost:1234/v1',
    });
    orchestrator = buildOrchestrator({
      ...repos,
      bus,
      runInTransaction: (work) => ctx.db.transaction(work),
      calcCost: ({ promptTokens }) => (promptTokens / 1000).toFixed(6),
      resolveSystemPrompt: async () => 'You work here.',
      resolveProvider: async () => ({ providerName: 'p', model: 'test-model', stream }),
      slots: 4,
      ...(memory && {
        contextAssemblerService: createContextAssemblerService({
          readTicketFiles: async () => null,
          ...repos,
          threadDigestService,
          runCheckpointService,
        }),
        contextPackerService: createContextPackerService(),
        runCheckpointService,
        threadDigestService,
        getContextMemorySettings: () => memory,
      }),
    });
  });
  afterEach(async () => {
    await orchestrator.shutdown();
    vi.unstubAllGlobals();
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

  const lastOf = (request: Sent[] | undefined) => request?.at(-1);
  const textOf = (request: Sent[] | undefined) =>
    (request ?? []).map(({ content }) => content).join('\n');
  const openDm = () =>
    repos.threadsRepo.getOrCreateDmThread({
      companyId,
      employeeId: iris,
      userId: HUMAN_USER_ID,
    });

  function ask(threadId: string, content: string, authorKind: 'user' | 'system' = 'user') {
    const messageId = repos.messagesRepo.append({
      threadId,
      authorId: HUMAN_USER_ID,
      authorKind,
      content,
    });
    startTurn(
      { ...repos, bus, orchestrator },
      { kind: 'chat', companyId, employeeId: iris, threadId, messageId },
    );
  }

  const answered = (count: number) => vi.waitFor(() => expect(requests).toHaveLength(count));

  it('is what a scan for work asks for, although the app wrote it', async () => {
    const dispatcher = createProactiveDispatcher({
      ...repos,
      bus,
      orchestrator,
      isProactiveEnabled: () => true,
    });
    const result = await dispatcher.enqueueProactive({
      companyId,
      employeeId: iris,
      trigger: 'background_monitor',
      triggerId: 'scan-1',
    });
    if (!result.success) throw new Error(result.error);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toEqual([
      { role: 'user', content: expect.stringContaining('Background monitoring task scan-1') },
    ]);
    const rows = repos.messagesRepo.listByThread(result.threadId);
    expect(rows.map(({ authorKind, content }) => [authorKind, content])).toEqual([
      ['system', expect.stringContaining('Background monitoring task scan-1')],
      ['employee', 'Answer 1'],
    ]);
  });

  it('is the notice that put an employee on a ticket', async () => {
    const threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: iris });
    ask(threadId, 'Ticket reassigned to Iris (Iris).', 'system');
    await answered(1);
    expect(lastOf(requests[0])).toEqual({
      role: 'user',
      content: 'Ticket reassigned to Iris (Iris).',
    });
  });

  it.each([
    [
      'as the provider counted it',
      true,
      { promptTokens: 9, costUsd: '0.009000', costStatus: 'known' },
    ],
    ['by its length when the provider counted nothing', false, { costStatus: 'estimated' }],
  ])('is billed %s', async (_how, counts, bill) => {
    countsTokens = counts;
    ask(openDm(), 'x'.repeat(400));
    const finished = await vi.waitFor(() => {
      const [run] = repos.runsRepo.listByEmployee(iris);
      expect(run?.status).toBe('success');
      return run;
    });
    expect(finished).toMatchObject(bill);
    expect(Number(finished?.costUsd)).toBeGreaterThan(0);
  });

  const limit = memory?.targetTokenBudget ?? 1200;
  /** About as many tokens as asked for, by the app's own estimate, with the point at the end. */
  const draftOf = (tokens: number) => {
    const point = ' DO NOT SEND THIS.';
    return `${'word '.repeat(tokens).slice(0, tokens * 4 - point.length)}${point}`;
  };

  it('reaches the model to its last word, with a long conversation before it', async () => {
    const threadId = openDm();
    for (let i = 0; i < 6; i++) {
      repos.messagesRepo.append({
        threadId,
        authorId: HUMAN_USER_ID,
        authorKind: 'user',
        content: `Earlier message ${i}. ${'word '.repeat(limit)}`,
      });
    }
    const draft = draftOf(Math.floor(limit * 0.9));
    ask(threadId, draft);
    await answered(1);
    expect(lastOf(requests[0])).toEqual({ role: 'user', content: draft });
    if (memory) expect(textOf(requests[0]).length / 4).toBeLessThanOrEqual(limit + 1);
  });

  it.runIf(memory)('is refused with a reason when it alone is over the limit', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failures: string[] = [];
    bus.subscribe(({ type, payload }) => {
      if (type === 'work.failed') failures.push((payload as { error: string }).error);
    });
    const threadId = openDm();
    ask(threadId, draftOf(limit + 1));
    await vi.waitFor(() => expect(failures).toHaveLength(1));
    expect(failures[0]).toBe(
      `Not answered, because the message takes up about ${limit + 1} tokens and Settings, Agents allows ${limit} for a turn. Shorten it, or raise "Context for every agent turn" there.`,
    );
    expect(requests).toEqual([]);
    expect(repos.runsRepo.listByEmployee(iris)).toEqual([]);
    expect(repos.turnRequestsRepo.list()).toEqual([]);

    ask(threadId, 'Shorter');
    await answered(1);
    expect(lastOf(requests[0])).toEqual({ role: 'user', content: 'Shorter' });
  });

  it('is the message each turn was started for, when two wait in one conversation', async () => {
    const threadId = openDm();
    ask(threadId, 'Write the report');
    ask(threadId, 'Book the room');
    await answered(2);

    expect(lastOf(requests[0])).toEqual({ role: 'user', content: 'Write the report' });
    expect(textOf(requests[0])).not.toContain('Book the room');
    expect(lastOf(requests[1])).toEqual({ role: 'user', content: 'Book the room' });
    if (memory?.recentTurnLimit !== 1) {
      expect(requests[1]?.map(({ content }) => content)).toEqual([
        'Write the report',
        'Answer 1',
        'Book the room',
      ]);
    }
  });
});
