/**
 * Scan for Work with a real queue behind it: what the employee is told, and
 * what happens to a ticket that somebody closes or takes while the scan runs.
 */

import type { ProviderStreamFn } from '@team-x/provider-router';
import type { EventType } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { createEventBus } from '../orchestrator/event-bus.js';
import { type Orchestrator, buildOrchestrator } from '../orchestrator/index.js';
import { createProactiveDispatcher } from '../orchestrator/proactive-dispatch.js';

import { isProactiveEnabled as isProactiveEnabledFor } from './proactive-switch.js';
import {
  type ProactiveTriggerService,
  createProactiveTriggerService,
} from './proactive-trigger-service.js';

describe('Scan for Work', () => {
  let ctx: TestDbHandle;
  let repos: ReturnType<typeof createRepos>;
  let orchestrator: Orchestrator;
  let service: ProactiveTriggerService;
  let companyId: string;
  let iris: string;
  let hire: (name: string, isSystem?: boolean) => string;
  let events: EventType[];
  let asked: string[];
  let askedNames: string[];
  /** The switch for every workspace. Each also has its own. */
  let isMasterOn: boolean;
  /** What the budgets say, and when. */
  let admit: () => Promise<{ allowed: boolean; policy: null; reason: null }>;
  /** Runs while the first employee answers. */
  let duringFirstReply: () => void | Promise<void>;

  const createRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    runsRepo: createRunsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
  });

  const open = (title: string, description = '') =>
    repos.ticketsRepo.create({
      companyId,
      title,
      description,
      reporterId: HUMAN_USER_ID,
      reporterKind: 'user',
    });
  const count = (type: EventType) => events.filter((event) => event === type).length;

  beforeEach(async () => {
    ctx = await makeTestDb();
    repos = createRepos();
    companyId = repos.companiesRepo.create({
      name: 'Alpha',
      slug: 'alpha',
      settings: { proactiveEnabled: true },
    });
    hire = (name, isSystem = false) =>
      repos.employeesRepo.create({
        companyId,
        rolePackId: 'pack',
        roleId: isSystem ? 'system-agent' : 'engineer',
        roleMdSha: 'sha',
        level: isSystem ? 'system' : 'ic',
        name,
        title: name,
        isSystem,
      });
    hire('System', true);
    iris = hire('Iris');
    events = [];
    asked = [];
    askedNames = [];
    duringFirstReply = () => undefined;
    isMasterOn = true;
    admit = async () => ({ allowed: true, policy: null, reason: null });

    const bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    bus.subscribe((event) => events.push(event.type));
    const stream: ProviderStreamFn = async function* ({ messages }) {
      asked.push(messages.map(({ content }) => String(content)).join('\n'));
      if (asked.length === 1) await duringFirstReply();
      yield { delta: 'Done.' };
      yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
    };
    const settingsRepo = {
      getProactive: () => ({ enabled: isMasterOn, autonomyMode: 'balanced' as const }),
    };
    const isProactiveEnabled = (id: string) =>
      isProactiveEnabledFor({ settingsRepo, companiesRepo: repos.companiesRepo }, id);
    orchestrator = buildOrchestrator({
      ...repos,
      bus,
      runInTransaction: (work) => ctx.db.transaction(work),
      calcCost: () => '0',
      isProactiveEnabled,
      resolveSystemPrompt: async () => 'system',
      resolveProvider: async ({ name }) => {
        askedNames.push(name);
        return { providerName: 'p', model: 'm', stream };
      },
      slots: 1,
    });
    const emit = (input: { type: EventType; companyId: string; payload: unknown }) =>
      bus.emit({ ...input, actorId: 'system', actorKind: 'system' });
    service = createProactiveTriggerService({
      ...repos,
      orchestrator,
      agenticLoopService: { start: vi.fn() },
      authorityResolver: { resolveEmployee: vi.fn() },
      goalsRepo: { listByCompany: () => [] },
      projectsRepo: { listByCompany: () => [] },
      settingsRepo,
      bus: { emit },
      dispatcher: createProactiveDispatcher({
        ...repos,
        threadsRepo: {
          create: (input) => repos.threadsRepo.create({ ...input, kind: 'proactive' }),
        },
        messagesRepo: {
          append: (input) => repos.messagesRepo.append({ ...input, authorKind: 'system' }),
        },
        orchestrator,
        bus: { emit },
        settingsRepo,
        isProactiveEnabled,
        budgetGovernance: { assertExecutionAllowed: () => admit() },
      }),
    });
  });
  afterEach(async () => {
    await orchestrator.shutdown();
    ctx.close();
  });

  it('tells the employee what the ticket asks for', async () => {
    const ticketId = open('Renew the certificate', 'It ends on Friday.\nUse the staging key.');
    expect(await service.scanForWork({ companyId })).toEqual({ queuedCount: 1 });

    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('Renew the certificate');
    expect(asked[0]).toContain('It ends on Friday.\nUse the staging key.');
    const thread = repos.threadsRepo
      .listByCompany(companyId)
      .find(({ kind }) => String(kind) === 'proactive');
    expect(thread?.ticketId).toBe(ticketId);
  });

  it.each([
    ['closed', (id: string) => repos.ticketsRepo.update(id, { status: 'done' })],
    ['put on hold', (id: string) => repos.ticketsRepo.update(id, { status: 'blocked' })],
    ['given to somebody', (id: string) => repos.ticketsRepo.assign(id, iris)],
  ])('skips a ticket that is %s during an earlier reply', async (_how, change) => {
    const tickets = [open('Alpha'), open('Beta')];
    const isAskedFor = (id: string) => asked[0]?.includes(id);
    duringFirstReply = () => change(String(tickets.find((id) => !isAskedFor(id))));

    expect(await service.scanForWork({ companyId })).toEqual({ queuedCount: 1 });
    expect(asked).toHaveLength(1);
    expect(count('proactive.work_started')).toBe(1);
    expect(count('proactive.work_queued')).toBe(1);
    expect(count('proactive.error')).toBe(0);
    expect(count('work.failed')).toBe(0);
  });

  describe('with somebody who was taken off a ticket', () => {
    it('takes turns among the others', async () => {
      hire('Omar');
      hire('Zoe');
      const [first, second, third] = repos.employeesRepo
        .listByCompany(companyId)
        .filter(({ isSystem }) => !isSystem);
      for (const title of ['Alpha', 'Beta', 'Gamma']) {
        repos.ticketsRepo.recordRemoval(open(title), String(first?.id));
      }
      expect(await service.scanForWork({ companyId })).toEqual({ queuedCount: 3 });
      expect(askedNames).toEqual([second?.name, third?.name, second?.name]);
    });

    it('leaves the ticket alone when there is nobody else', async () => {
      repos.ticketsRepo.recordRemoval(open('Alpha'), iris);
      expect(await service.scanForWork({ companyId })).toEqual({ queuedCount: 0 });
      expect(asked).toEqual([]);
      expect(count('proactive.error')).toBe(0);
    });

    it('does not start a turn that waited while they were taken off', async () => {
      const ticketId = open('Alpha');
      orchestrator.pause();
      const scan = service.scanForWork({ companyId });
      await vi.waitFor(() => expect(repos.turnRequestsRepo.list()).toHaveLength(1));
      repos.ticketsRepo.recordRemoval(ticketId, iris);
      orchestrator.resume();
      expect(await scan).toEqual({ queuedCount: 0 });
      expect(asked).toEqual([]);
    });
  });

  describe.each([
    [
      'for every workspace',
      () => {
        isMasterOn = false;
      },
    ],
    ['for this workspace', () => service.setEnabled({ companyId, enabled: false })],
  ])('when proactive work is switched off %s', (_where, switchOff) => {
    it('finishes the reply that is running and starts no other', async () => {
      open('Alpha');
      open('Beta');
      duringFirstReply = () => void switchOff();
      expect(await service.scanForWork({ companyId })).toEqual({ queuedCount: 1 });
      expect(asked).toHaveLength(1);
      expect(count('work.completed')).toBe(1);
      expect(count('proactive.work_started')).toBe(1);
      expect(count('proactive.error')).toBe(0);
    });

    it('does not start a turn that was waiting', async () => {
      open('Alpha');
      orchestrator.pause();
      const scan = service.scanForWork({ companyId });
      await vi.waitFor(() => expect(repos.turnRequestsRepo.list()).toHaveLength(1));
      switchOff();
      orchestrator.resume();
      expect(await scan).toEqual({ queuedCount: 0 });
      expect(asked).toEqual([]);
      expect(count('proactive.work_started')).toBe(0);
      expect(repos.turnRequestsRepo.list()).toEqual([]);
    });

    it('asks nobody after a budget check during which it happened', async () => {
      open('Alpha');
      const { allowed, policy, reason } = await admit();
      admit = async () => {
        switchOff();
        return { allowed, policy, reason };
      };
      expect(await service.scanForWork({ companyId })).toEqual({ queuedCount: 0 });
      expect(repos.threadsRepo.listByCompany(companyId)).toEqual([]);
    });

    it('does not start a scanned ticket that was taken over from the last session', async () => {
      const ticketId = open('Alpha');
      const threadId = repos.threadsRepo.create({ companyId, kind: 'dm', createdBy: iris });
      const triggerMessageId = repos.messagesRepo.append({
        threadId,
        authorId: 'system',
        authorKind: 'system',
        content: 'Do it',
      });
      switchOff();
      await orchestrator.enqueueAgentReply({
        threadId,
        employeeId: iris,
        triggerMessageId,
        source: { kind: 'work-scan', ticketId },
      });
      expect(asked).toEqual([]);
    });
  });

  it('sends what the ticket says once its turn starts', async () => {
    const ticketId = open('Leaflet', 'Send to print now.');
    orchestrator.pause();
    const scan = service.scanForWork({ companyId });
    await vi.waitFor(() => expect(repos.turnRequestsRepo.list()).toHaveLength(1));
    repos.ticketsRepo.update(ticketId, { description: 'Do not print.' });
    orchestrator.resume();
    expect(await scan).toEqual({ queuedCount: 1 });
    expect(asked[0]).toContain('Do not print.');
    expect(asked[0]).not.toContain('Send to print now.');
  });

  it('does not count or start a ticket that is closed while its turn waits', async () => {
    const ticketId = open('First');
    orchestrator.pause();
    const scan = service.scanForWork({ companyId });
    await vi.waitFor(() => expect(repos.turnRequestsRepo.list()).toHaveLength(1));
    repos.ticketsRepo.update(ticketId, { status: 'done' });
    orchestrator.resume();

    expect(await scan).toEqual({ queuedCount: 0 });
    expect(asked).toEqual([]);
    expect(count('proactive.work_started')).toBe(0);
    expect(count('proactive.error')).toBe(0);
  });
});
