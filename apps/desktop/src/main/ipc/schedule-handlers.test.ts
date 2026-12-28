/** Schedule entries over a real database: what an edit changes, and when it wakes somebody. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAgentWakeupRequestsRepo } from '../db/repos/agent-wakeup-requests.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createScheduleItemsRepo } from '../db/repos/schedule-items.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

const HOUR = 3_600_000;

describe('schedule handlers', () => {
  let ctx: TestDbHandle;
  let api: ReturnType<typeof createIpcHandlers>;
  let wakeups: ReturnType<typeof createAgentWakeupRequestsRepo>;
  let companyId: string;
  let ada: string;
  let ben: string;
  const emit = vi.fn();

  beforeEach(async () => {
    ctx = await makeTestDb();
    emit.mockReset();
    wakeups = createAgentWakeupRequestsRepo(ctx.db);
    const companies = createCompaniesRepo(ctx.db);
    const employees = createEmployeesRepo(ctx.db);
    api = createIpcHandlers({
      companiesRepo: companies,
      employeesRepo: employees,
      scheduleItemsRepo: createScheduleItemsRepo(ctx.db),
      agentWakeupRequestsRepo: wakeups,
      ticketsRepo: { getById: () => null },
      projectsRepo: { getById: () => null },
      goalsRepo: { getById: () => null },
      orchestrator: {
        callOff: (_what: unknown, change?: () => void) => ctx.db.transaction(() => change?.()),
      },
      bus: { emit },
    } as unknown as IpcHandlerDeps);

    companyId = companies.create({ name: 'Acme', slug: 'acme' });
    const hire = (name: string) =>
      employees.create({
        companyId,
        rolePackId: 'strategia-official',
        roleId: 'swe',
        roleMdSha: 'sha',
        level: 'ic',
        name,
        title: 'Engineer',
        toolsAllowed: [],
        toolsDenied: [],
      });
    ada = hire('Ada');
    ben = hire('Ben');
  });
  afterEach(() => ctx.close());

  const schedule = (startsAt: number) =>
    api.scheduleCreate({ companyId, title: 'Review', startsAt, assigneeId: ada });
  const entry = async (id: string) => {
    const items = await api.scheduleList({ companyId, includeDerived: false });
    return items.find((item) => item.id === id);
  };
  const pending = () => wakeups.listByCompany(companyId).filter((row) => row.status === 'pending');

  /** An entry whose start has passed and whose assignee has already been woken for it. */
  async function scheduleAlreadyRun() {
    const { scheduleItemId, wakeupRequestId } = await schedule(Date.now() - HOUR);
    wakeups.markAsCompleted(wakeupRequestId as string, {});
    return { scheduleItemId, wakeupRequestId: wakeupRequestId as string };
  }

  it('changes only the fields it is given', async () => {
    const { scheduleItemId } = await schedule(Date.now() + HOUR);
    const before = await entry(scheduleItemId);
    await api.scheduleUpdate({ scheduleItemId, title: '  Final review ' });
    expect(await entry(scheduleItemId)).toMatchObject({
      title: 'Final review',
      startsAt: before?.startsAt,
      assigneeId: ada,
    });
  });

  it('moves the wakeup with the entry', async () => {
    const { scheduleItemId, wakeupRequestId } = await schedule(Date.now() + HOUR);
    const startsAt = Date.now() + 5 * HOUR;
    await api.scheduleUpdate({ scheduleItemId, startsAt });
    expect(wakeups.getById(wakeupRequestId as string)?.status).toBe('cancelled');
    expect(pending()).toMatchObject([{ agentId: ada, scheduledFor: startsAt }]);
  });

  it('tells a waiting wakeup about the new title', async () => {
    const { scheduleItemId } = await schedule(Date.now() + HOUR);
    await api.scheduleUpdate({ scheduleItemId, title: 'Final review' });
    expect(pending()).toHaveLength(1);
    expect(pending()[0]?.contextJson).toContain('Final review');
  });

  it('does not wake somebody again for an entry they have already worked on', async () => {
    const { scheduleItemId, wakeupRequestId } = await scheduleAlreadyRun();
    await api.scheduleUpdate({ scheduleItemId, title: 'Final review', assigneeId: ada });
    expect(pending()).toEqual([]);
    expect(await entry(scheduleItemId)).toMatchObject({ title: 'Final review', wakeupRequestId });
  });

  it('wakes the new assignee, or the same one at a new time', async () => {
    const { scheduleItemId } = await scheduleAlreadyRun();
    await api.scheduleUpdate({ scheduleItemId, assigneeId: ben });
    expect(pending()).toMatchObject([{ agentId: ben }]);

    const again = await scheduleAlreadyRun();
    const startsAt = Date.now() + HOUR;
    await api.scheduleUpdate({ scheduleItemId: again.scheduleItemId, startsAt });
    expect(pending()).toContainEqual(
      expect.objectContaining({ agentId: ada, scheduledFor: startsAt }),
    );
  });

  it('keeps the record of a wakeup that ran when the entry is finished or deleted', async () => {
    const finished = await scheduleAlreadyRun();
    await api.scheduleComplete({ scheduleItemId: finished.scheduleItemId });
    const deleted = await scheduleAlreadyRun();
    await api.scheduleDelete({ scheduleItemId: deleted.scheduleItemId });
    for (const { wakeupRequestId } of [finished, deleted]) {
      expect(wakeups.getById(wakeupRequestId)?.status).toBe('completed');
    }
  });

  it('stops a wakeup that is waiting for another try', async () => {
    const { scheduleItemId, wakeupRequestId } = await schedule(Date.now() - HOUR);
    wakeups.markAsFailedWithRetry(wakeupRequestId as string, 'no provider');
    await api.scheduleComplete({ scheduleItemId });
    expect(wakeups.getById(wakeupRequestId as string)?.status).toBe('cancelled');
  });

  it('names the entry in its events', async () => {
    const { scheduleItemId } = await schedule(Date.now() + HOUR);
    await api.scheduleUpdate({ scheduleItemId, title: 'Final review' });
    await api.scheduleComplete({ scheduleItemId });
    const events = emit.mock.calls.map(([event]) => event);
    expect(events.map((event) => [event.type, event.payload.title])).toEqual([
      ['schedule.created', 'Review'],
      ['schedule.updated', 'Final review'],
      ['schedule.completed', 'Final review'],
    ]);
    expect(events[1].payload.patchedKeys).toEqual(['title']);
  });
});
