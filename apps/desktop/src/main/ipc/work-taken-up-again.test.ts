/** Work that is taken up again after somebody left, or that is finished more than once. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { createAgentWakeupRequestsRepo } from '../db/repos/agent-wakeup-requests.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createGoalsRepo } from '../db/repos/goals.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createPendingDelegationsRepo } from '../db/repos/pending-delegations.js';
import { createProjectsRepo } from '../db/repos/projects.js';
import { createScheduleItemsRepo } from '../db/repos/schedule-items.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import {
  type AgenticToolsWriteDeps,
  createInMemoryEscalationTracker,
} from '../services/planner-tools/deps.js';
import { buildReviewDeliverableTool } from '../services/planner-tools/review-deliverable.js';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

const START = Date.UTC(2026, 3, 1);

describe('work that is taken up again', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let ana: string;
  let bob: string;
  let events: Array<{ type: string; payload: unknown }>;
  let repos: ReturnType<typeof makeRepos>;
  let api: ReturnType<typeof createIpcHandlers>;
  const bus = {
    emit: (event: { type: string; payload: unknown }) => {
      events.push(event);
    },
  };

  const makeRepos = () => ({
    companiesRepo: createCompaniesRepo(ctx.db),
    employeesRepo: createEmployeesRepo(ctx.db),
    threadsRepo: createThreadsRepo(ctx.db),
    messagesRepo: createMessagesRepo(ctx.db),
    ticketsRepo: createTicketsRepo(ctx.db),
    projectsRepo: createProjectsRepo(ctx.db),
    goalsRepo: createGoalsRepo(ctx.db),
    scheduleItemsRepo: createScheduleItemsRepo(ctx.db),
    agentWakeupRequestsRepo: createAgentWakeupRequestsRepo(ctx.db),
    turnRequestsRepo: createTurnRequestsRepo(ctx.db),
    runInTransaction: <T>(work: () => T): T => ctx.db.transaction(work),
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    ctx = await makeTestDb();
    events = [];
    repos = makeRepos();
    companyId = repos.companiesRepo.create({ name: 'Acme', slug: 'acme' });
    const hire = (name: string) =>
      repos.employeesRepo.create({
        companyId,
        rolePackId: 'pack',
        roleId: 'dev',
        roleMdSha: 'sha',
        level: 'ic',
        name,
        title: 'Developer',
      });
    ana = hire('Ana');
    bob = hire('Bob');
    api = createIpcHandlers({
      ...repos,
      bus,
      orchestrator: {
        enqueueChat: vi.fn(async () => undefined),
        callOff: vi.fn((_what, change) => change?.()),
      },
    } as unknown as IpcHandlerDeps);
  });
  afterEach(() => {
    ctx.close();
    vi.useRealTimers();
  });

  const ticket = (id: string) => {
    const row = repos.ticketsRepo.getById(id);
    if (!row) throw new Error(`no ticket ${id}`);
    return row;
  };
  const later = () => vi.setSystemTime(Date.now() + 60_000);
  const eventTypes = () => events.map(({ type }) => type);
  const lastNote = (id: string) =>
    repos.messagesRepo.listByThread(ticket(id).threadId ?? '').at(-1)?.content;

  async function finishedTicketOf(assigneeId: string) {
    const { ticketId } = await api.ticketsCreate({ companyId, title: 'Report', assigneeId });
    await api.ticketsClose({ ticketId });
    events.length = 0;
    return ticketId;
  }

  const review = (
    ticketId: string,
    whileAsked: () => void = () => undefined,
    plan: Pick<AgenticToolsWriteDeps, 'escalationTracker'> & { planId?: string } = {},
  ) =>
    buildReviewDeliverableTool({
      escalationTracker: plan.escalationTracker,
      companyId,
      actorId: ana,
      employeesRepo: repos.employeesRepo,
      ticketsRepo: repos.ticketsRepo,
      messagesRepo: repos.messagesRepo,
      projectsRepo: repos.projectsRepo,
      pendingDelegationsRepo: createPendingDelegationsRepo(ctx.db),
      bus,
      orchestrator: { canResolveProvider: async () => true },
      providerComplete: async () => {
        whileAsked();
        return { text: 'Too thin.' };
      },
      workload: { openTicketCount: () => 0, inMeeting: () => false, avgCompletionMs: () => null },
    }).execute({ ticketId, action: 'reject', planId: plan.planId }, {
      companyId,
      signal: new AbortController().signal,
    } as never);

  const WAYS_TO_REOPEN: Array<[string, (ticketId: string) => Promise<unknown>]> = [
    ['the board', (ticketId) => api.ticketsUpdate({ ticketId, status: 'in-progress' })],
    ['the reopen action', (ticketId) => api.ticketsReopen({ ticketId })],
    ['a rejected review', (ticketId) => review(ticketId)],
  ];

  describe.each(WAYS_TO_REOPEN)('a ticket reopened by %s', (_name, reopen) => {
    it('is nobody’s when its assignee has left, and says why', async () => {
      const ticketId = await finishedTicketOf(bob);
      repos.employeesRepo.fire(bob);
      expect(ticket(ticketId).assigneeId).toBe(bob);

      await reopen(ticketId);

      expect(ticket(ticketId)).toMatchObject({ assigneeId: null, closedAt: null });
      expect(ticket(ticketId).status).not.toBe('done');
      expect(lastNote(ticketId)).toBe('Bob no longer works here, so this ticket has no assignee.');
      expect(eventTypes().filter((type) => type.startsWith('ticket.'))).toEqual([
        'ticket.reopened',
      ]);
    });

    it('stays with somebody who still works here', async () => {
      const ticketId = await finishedTicketOf(bob);
      const note = lastNote(ticketId);
      await reopen(ticketId);
      expect(ticket(ticketId).assigneeId).toBe(bob);
      expect(lastNote(ticketId)).toBe(note);
    });
  });

  it('has no assignee when they leave while the review is being written', async () => {
    const ticketId = await finishedTicketOf(bob);
    await review(ticketId, () => repos.employeesRepo.fire(bob));
    expect(ticket(ticketId)).toMatchObject({ status: 'open', assigneeId: null });
  });

  describe('a review whose verdict comes too late', () => {
    const changes: Array<[string, (ticketId: string) => void]> = [
      [
        'finished again',
        (ticketId) => {
          repos.ticketsRepo.reopen(ticketId);
          later();
          repos.ticketsRepo.update(ticketId, { status: 'done' });
        },
      ],
      ['reopened', (ticketId) => repos.ticketsRepo.reopen(ticketId)],
      ['put on hold', (ticketId) => repos.ticketsRepo.update(ticketId, { status: 'blocked' })],
    ];

    it.each(changes)('counts for nothing once the ticket is %s', async (_how, change) => {
      const ticketId = await finishedTicketOf(bob);
      const escalationTracker = createInMemoryEscalationTracker();
      escalationTracker.recordFailure('plan-1');
      escalationTracker.recordFailure('plan-1');

      const verdict = await review(ticketId, () => change(ticketId), {
        escalationTracker,
        planId: 'plan-1',
      });

      expect(verdict).toMatchObject({ superseded: true, escalated: false, reopened: false });
      expect(eventTypes()).toEqual(['review.requested', 'review.completed']);
      expect(events.at(-1)?.payload).toMatchObject({ superseded: true, escalated: false });
      // The next failure is the third, and not the fourth.
      expect(escalationTracker.recordFailure('plan-1')).toBe(3);
    });

    it('counts while the work it is about still stands', async () => {
      const ticketId = await finishedTicketOf(bob);
      const escalationTracker = createInMemoryEscalationTracker();
      const verdict = await review(ticketId, undefined, { escalationTracker, planId: 'plan-1' });
      expect(verdict).toMatchObject({ superseded: false, reopened: true });
      expect(escalationTracker.recordFailure('plan-1')).toBe(2);
    });
  });

  describe('a finished ticket that is given to somebody', () => {
    it('is open again, and says so', async () => {
      const ticketId = await finishedTicketOf(bob);
      await api.ticketsAssign({ ticketId, assigneeId: ana });

      expect(ticket(ticketId)).toMatchObject({
        status: 'in-progress',
        assigneeId: ana,
        closedAt: null,
      });
      expect(eventTypes()).toEqual(['ticket.reopened', 'ticket.assigned']);
    });

    it('gets a new closing time the next time it is finished, which then stays', async () => {
      const ticketId = await finishedTicketOf(bob);
      const firstClose = ticket(ticketId).closedAt;
      later();
      await api.ticketsAssign({ ticketId, assigneeId: ana });
      later();
      await api.ticketsUpdate({ ticketId, status: 'done' });
      const secondClose = ticket(ticketId).closedAt;
      expect(secondClose).toBe(Number(firstClose) + 120_000);

      later();
      events.length = 0;
      await api.ticketsUpdate({ ticketId, status: 'done' });
      await api.ticketsClose({ ticketId });
      expect(ticket(ticketId).closedAt).toBe(secondClose);
      expect(eventTypes()).toEqual(['ticket.updated']);
    });
  });

  it('gets a new closing time when an older version left the last one on an open ticket', () => {
    const id = repos.ticketsRepo.create({
      companyId,
      title: 'Report',
      status: 'in-progress',
      reporterId: HUMAN_USER_ID,
      closedAt: 5,
    });
    repos.ticketsRepo.update(id, { status: 'done' });
    expect(ticket(id).closedAt).toBe(START);
  });

  it('leaves a ticket alone that is reopened while somebody works on it', async () => {
    const { ticketId } = await api.ticketsCreate({ companyId, title: 'Report', assigneeId: bob });
    events.length = 0;
    await api.ticketsReopen({ ticketId });
    expect(ticket(ticketId).status).toBe('in-progress');
    expect(events).toEqual([]);
  });

  it('leaves a project without a lead when its lead has left', async () => {
    const { projectId } = await api.projectsCreate({ companyId, title: 'Launch', leadId: bob });
    await api.projectsUpdate({ projectId, status: 'completed' });
    repos.employeesRepo.fire(bob);
    await api.projectsUpdate({ projectId, title: 'The launch' });
    expect(repos.projectsRepo.getById(projectId)?.leadId).toBe(bob);

    events.length = 0;
    await api.projectsUpdate({ projectId, status: 'active' });

    expect(repos.projectsRepo.getById(projectId)?.leadId).toBeNull();
    expect(events[0]?.payload).toMatchObject({ patchedKeys: ['status', 'leadId'] });
  });

  it('wakes nobody for a schedule entry whose assignee has left', async () => {
    const { scheduleItemId } = await api.scheduleCreate({
      companyId,
      title: 'Standup',
      startsAt: START + 3_600_000,
      assigneeId: bob,
    });
    await api.scheduleComplete({ scheduleItemId });
    repos.employeesRepo.fire(bob);

    await api.scheduleUpdate({ scheduleItemId, status: 'scheduled' });

    expect(repos.scheduleItemsRepo.getById(scheduleItemId)).toMatchObject({
      status: 'scheduled',
      assigneeId: null,
      wakeupRequestId: null,
    });
  });
});
