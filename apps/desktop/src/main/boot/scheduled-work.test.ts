import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { createAgentWakeupRequestsRepo } from '../db/repos/agent-wakeup-requests.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import {
  type CreateScheduleItemInput,
  createScheduleItemsRepo,
} from '../db/repos/schedule-items.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createHeartbeatService } from '../orchestrator/heartbeat-service.js';

import {
  type ScheduledWakeup,
  type ScheduledWorkDeps,
  startScheduledWork,
} from './scheduled-work.js';

describe('work from the schedule', () => {
  let ctx: TestDbHandle;
  let deps: ScheduledWorkDeps;
  let companyId: string;
  let iris: string;
  const enqueueChat = vi.fn(async (_args: unknown): Promise<void> => undefined);
  const emit = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    ctx = await makeTestDb();
    deps = {
      scheduleItemsRepo: createScheduleItemsRepo(ctx.db),
      threadsRepo: createThreadsRepo(ctx.db),
      messagesRepo: createMessagesRepo(ctx.db),
      ticketsRepo: createTicketsRepo(ctx.db),
      turnRequestsRepo: createTurnRequestsRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      orchestrator: { enqueueChat, enqueueAgentReply: vi.fn() },
      bus: { emit },
    };
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Alpha', slug: 'alpha' });
    iris = createEmployeesRepo(ctx.db).create({
      companyId,
      rolePackId: 'pack',
      roleId: 'role',
      roleMdSha: 'sha',
      level: 'ic',
      name: 'Iris',
      title: 'Engineer',
    });
  });

  afterEach(() => ctx.close());

  const start = (wakeup: Omit<ScheduledWakeup, 'id'>) =>
    startScheduledWork(deps, { id: 'wakeup', ...wakeup }, () => undefined);
  const plan = (input: Partial<CreateScheduleItemInput> = {}): string =>
    deps.scheduleItemsRepo.create({
      companyId,
      title: 'Weekly numbers',
      description: 'Compare with last week.',
      startsAt: Date.now(),
      assigneeId: iris,
      createdById: HUMAN_USER_ID,
      ...input,
    });

  it('asks the assignee in their conversation, with the title and the details', () => {
    const scheduleItemId = plan();
    start({ agentId: iris, triggerId: scheduleItemId });

    const threadId = deps.threadsRepo.getOrCreateDmThread({
      companyId,
      employeeId: iris,
      userId: HUMAN_USER_ID,
    });
    const [message] = deps.messagesRepo.listByThread(threadId);
    expect(message?.content).toContain('Weekly numbers');
    expect(message?.content).toContain('Compare with last week.');
    expect(enqueueChat).toHaveBeenCalledExactlyOnceWith({
      threadId,
      employeeId: iris,
      userMessageId: message?.id,
      source: {
        kind: 'schedule',
        scheduleItemId,
        startsAt: deps.scheduleItemsRepo.getById(scheduleItemId)?.startsAt,
      },
    });
    expect(emit.mock.calls.map(([event]) => event.type)).toEqual([
      'thread.created',
      'message.persisted',
    ]);
  });

  it('writes into the conversation of the linked ticket', () => {
    const threadId = deps.threadsRepo.create({
      companyId,
      kind: 'ticket',
      createdBy: HUMAN_USER_ID,
    });
    const ticketId = createTicketsRepo(ctx.db).create({
      companyId,
      title: 'Report',
      reporterId: HUMAN_USER_ID,
      threadId,
    });

    start({ agentId: iris, triggerId: plan({ ticketId }) });

    expect(enqueueChat).toHaveBeenCalledWith(expect.objectContaining({ threadId }));
    expect(deps.threadsRepo.listMembers(threadId).map((member) => member.memberId)).toEqual([iris]);
  });

  it('starts nothing for an entry that is done, gone or no longer theirs', () => {
    start({ agentId: iris, triggerId: plan({ status: 'completed' }) });
    start({ agentId: iris, triggerId: 'gone' });
    start({ agentId: iris, triggerId: plan({ assigneeId: null }) });
    expect(enqueueChat).not.toHaveBeenCalled();
  });

  it('starts an entry for its own wakeup only, and is done with one that was replaced', () => {
    const wakeups = createAgentWakeupRequestsRepo(ctx.db);
    const triggerId = plan();
    const [replaced, current] = [0, 1].map(() =>
      wakeups.create({ companyId, agentId: iris, triggerType: 'schedule', triggerId }),
    ) as [string, string];
    deps.scheduleItemsRepo.update(triggerId, { wakeupRequestId: current });
    const onStored = vi.fn();

    startScheduledWork(deps, { id: replaced, agentId: iris, triggerId }, onStored);
    expect(onStored).toHaveBeenCalledTimes(1);
    expect(enqueueChat).not.toHaveBeenCalled();

    startScheduledWork(deps, { id: current, agentId: iris, triggerId }, onStored);
    expect(onStored).toHaveBeenCalledTimes(2);
    expect(enqueueChat).toHaveBeenCalledTimes(1);
  });

  it('says so when the turn cannot start', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    enqueueChat.mockRejectedValueOnce(new Error('No provider is set up.'));
    start({ agentId: iris, triggerId: plan() });
    await vi.waitFor(() =>
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'work.failed',
          payload: expect.objectContaining({ error: 'No provider is set up.' }),
        }),
      ),
    );
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('drops what comes due while the workspace is archived, and keeps what is ahead', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'],
    });
    const companies = createCompaniesRepo(ctx.db);
    const wakeups = createAgentWakeupRequestsRepo(ctx.db);
    const heartbeat = createHeartbeatService({
      agentWakeupRequestsRepo: wakeups,
      employeesRepo: createEmployeesRepo(ctx.db),
      bus: deps.bus as never,
      startScheduledWork: (request, onStored) => startScheduledWork(deps, request, onStored),
    });
    const wakeUp = (scheduledFor: number, title: string) =>
      wakeups.create({
        companyId,
        agentId: iris,
        scheduledFor,
        triggerType: 'schedule',
        triggerId: plan({ title }),
      });
    wakeUp(Date.now() - 1, 'Missed');
    wakeUp(Date.now() + 3_600_000, 'Ahead');
    companies.archive(companyId);
    heartbeat.start(60_000);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(enqueueChat).not.toHaveBeenCalled();

    wakeups.cancelDue(companyId);
    companies.restore(companyId);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(enqueueChat).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(enqueueChat).toHaveBeenCalledTimes(1);

    heartbeat.stop();
    vi.useRealTimers();
  });

  it('runs once when a schedule wakeup is due, and for no other kind of wakeup', async () => {
    const wakeups = createAgentWakeupRequestsRepo(ctx.db);
    const heartbeat = createHeartbeatService({
      agentWakeupRequestsRepo: wakeups,
      employeesRepo: createEmployeesRepo(ctx.db),
      bus: deps.bus as never,
      startScheduledWork: (request, onStored) => startScheduledWork(deps, request, onStored),
    });
    const due = { companyId, agentId: iris, scheduledFor: Date.now() - 1 };
    const scheduled = wakeups.create({ ...due, triggerType: 'schedule', triggerId: plan() });
    wakeups.create({ ...due, triggerType: 'ticket_assigned', triggerId: 'ticket' });

    await heartbeat.processWakeupQueue(companyId);
    await heartbeat.processWakeupQueue(companyId);

    expect(enqueueChat).toHaveBeenCalledTimes(1);
    expect(wakeups.getById(scheduled)?.status).toBe('completed');
  });

  describe('is handed over once', () => {
    let wakeups: ReturnType<typeof createAgentWakeupRequestsRepo>;
    let heartbeat: ReturnType<typeof createHeartbeatService>;
    let wakeupId: string;

    beforeEach(() => {
      wakeups = createAgentWakeupRequestsRepo(ctx.db);
      heartbeat = createHeartbeatService({
        agentWakeupRequestsRepo: wakeups,
        employeesRepo: createEmployeesRepo(ctx.db),
        bus: deps.bus as never,
        startScheduledWork: (request, onStored) => startScheduledWork(deps, request, onStored),
      });
      wakeupId = wakeups.create({
        companyId,
        agentId: iris,
        scheduledFor: Date.now() - 1,
        triggerType: 'schedule',
        triggerId: plan(),
      });
    });
    const asked = () =>
      deps.threadsRepo
        .listByCompany(companyId)
        .flatMap(({ id }) => deps.messagesRepo.listByThread(id));

    it('when its outcome cannot be stored at first', async () => {
      const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      ctx.raw.run(`CREATE TRIGGER broken BEFORE UPDATE ON agent_wakeup_requests
        WHEN NEW.status = 'completed' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
      await heartbeat.processWakeupQueue(companyId);
      expect(report).toHaveBeenCalledTimes(1);
      expect(asked()).toEqual([]);
      expect(deps.turnRequestsRepo.list()).toEqual([]);
      expect(enqueueChat).not.toHaveBeenCalled();

      ctx.raw.run('DROP TRIGGER broken');
      wakeups.update(wakeupId, { nextRetryAt: Date.now() - 1 });
      await heartbeat.processWakeupQueue(companyId);
      await heartbeat.processWakeupQueue(companyId);
      await heartbeat.processWakeupQueue(companyId);
      expect(asked()).toHaveLength(1);
      expect(enqueueChat).toHaveBeenCalledTimes(1);
      expect(wakeups.getById(wakeupId)?.status).toBe('completed');
    });

    it('when the app closed while it was at it', async () => {
      wakeups.markAsProcessing(wakeupId);
      expect(wakeups.listCompaniesWithDueWork()).toEqual([companyId]);
      await heartbeat.processWakeupQueue(companyId);
      await heartbeat.processWakeupQueue(companyId);
      expect(asked()).toHaveLength(1);
      expect(enqueueChat).toHaveBeenCalledTimes(1);
      expect(wakeups.getById(wakeupId)?.status).toBe('completed');
    });

    it('when what follows cannot be announced', async () => {
      const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      emit.mockImplementation(({ type }) => {
        if (type === 'message.persisted') throw new Error('nobody listens');
      });
      await heartbeat.processWakeupQueue(companyId);
      emit.mockReset();
      expect(report).toHaveBeenCalledTimes(1);
      expect(wakeups.getById(wakeupId)?.status).toBe('completed');
      expect(asked()).toHaveLength(1);
      expect(enqueueChat).toHaveBeenCalledTimes(1);
    });

    it('not at all after its workspace was archived meanwhile', () => {
      wakeups.markAsProcessing(wakeupId);
      wakeups.cancelDue(companyId);
      expect(wakeups.listCompaniesWithDueWork()).toEqual([]);
    });
  });
});
