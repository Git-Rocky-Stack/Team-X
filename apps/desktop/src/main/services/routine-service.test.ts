import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createRoutinesRepo } from '../db/repos/routines.js';
import { companies, employees } from '../db/schema.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { createRoutineService } from './routine-service.js';

let ctx: TestDbHandle;

beforeEach(async () => {
  ctx = await makeTestDb();
  ctx.db
    .insert(companies)
    .values({
      id: 'company-1',
      name: 'Alpha',
      slug: 'alpha',
      createdAt: 1,
      settingsJson: '{}',
      icon: null,
      theme: 'dark',
      status: 'running',
    })
    .run();
  ctx.db
    .insert(employees)
    .values({
      id: 'employee-1',
      companyId: 'company-1',
      rolePackId: 'strategia-official',
      roleId: 'ceo',
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
      status: 'idle',
      modelPref: null,
      providerPref: null,
      toolsAllowedJson: '[]',
      toolsDeniedJson: '[]',
      avatar: null,
      isSystem: false,
      createdAt: 1,
    })
    .run();
});

afterEach(() => {
  vi.unstubAllEnvs();
  ctx.close();
});

describe('routine service', () => {
  it('creates routines with computed next run time and unique slugs', () => {
    const nowMs = 1_000;
    const service = createRoutineService({
      routinesRepo: createRoutinesRepo(ctx.db),
      companiesRepo: createCompaniesRepo(ctx.db),
      employeesRepo: createEmployeesRepo(ctx.db),
      createTicket: vi.fn(async () => ({ ticketId: 'ticket-1' })),
      now: () => nowMs,
    });

    const firstId = service.create({
      companyId: 'company-1',
      name: 'Daily Review',
      schedule: { triggerKind: 'daily', timeOfDay: '09:00' },
      workConfig: {
        title: 'Review queue',
        description: '',
        assigneeId: 'employee-1',
        priority: 'high',
        labels: ['ops'],
      },
    });
    const secondId = service.create({
      companyId: 'company-1',
      name: 'Daily Review',
      schedule: { triggerKind: 'daily', timeOfDay: '09:00' },
      workConfig: {
        title: 'Review queue again',
        description: '',
        assigneeId: 'employee-1',
        priority: 'medium',
        labels: [],
      },
    });

    const routines = service.list('company-1');

    expect(firstId).not.toBe(secondId);
    expect(routines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: 'daily-review', nextRunAt: expect.any(Number) }),
        expect.objectContaining({ slug: 'daily-review-2' }),
      ]),
    );
  });

  it('materializes due routines into visible tickets and persists the run', async () => {
    let nowMs = new Date('2026-04-22T08:00:00.000Z').getTime();
    const createTicket = vi.fn(async () => ({ ticketId: 'ticket-42' }));
    const service = createRoutineService({
      routinesRepo: createRoutinesRepo(ctx.db),
      companiesRepo: createCompaniesRepo(ctx.db),
      employeesRepo: createEmployeesRepo(ctx.db),
      createTicket,
      now: () => nowMs,
    });

    const routineId = service.create({
      companyId: 'company-1',
      name: 'Interval Sweep',
      schedule: { triggerKind: 'interval', intervalMinutes: 30 },
      workConfig: {
        title: 'Sweep queue',
        description: 'Check blockers',
        assigneeId: 'employee-1',
        priority: 'medium',
        labels: ['ops'],
      },
    });

    nowMs += 31 * 60_000;
    const runs = await service.tick('company-1');
    const routines = service.list('company-1');
    const history = service.listRuns({ companyId: 'company-1', routineId });

    expect(createTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'company-1',
        title: 'Sweep queue',
        assigneeId: 'employee-1',
      }),
    );
    expect(runs[0]).toEqual(
      expect.objectContaining({
        routineId,
        status: 'success',
        ticketId: 'ticket-42',
      }),
    );
    expect(history[0]?.ticketId).toBe('ticket-42');
    expect(routines[0]?.lastRunStatus).toBe('success');
    expect(routines[0]?.nextRunAt).toBeGreaterThan(nowMs);
  });

  it.each([
    // Clocks go forward on 8 March 2026: 02:30 does not exist that day.
    ['daily', { triggerKind: 'daily', timeOfDay: '02:30' }, 7, [8, 9, 10]],
    ['weekly', { triggerKind: 'weekly', dayOfWeek: 0, timeOfDay: '02:30' }, 7, [8, 15, 22]],
  ] as const)(
    'keeps the %s time across the change to summer time',
    async (_kind, schedule, day, days) => {
      vi.stubEnv('TZ', 'America/New_York');
      let nowMs = new Date(2026, 2, day, 12, 0).getTime();
      const service = createRoutineService({
        routinesRepo: createRoutinesRepo(ctx.db),
        companiesRepo: createCompaniesRepo(ctx.db),
        employeesRepo: createEmployeesRepo(ctx.db),
        createTicket: vi.fn(async () => ({ ticketId: 'ticket-1' })),
        now: () => nowMs,
      });
      service.create({
        companyId: 'company-1',
        name: 'Night check',
        schedule,
        workConfig: {
          title: 'Check',
          description: '',
          assigneeId: null,
          priority: 'low',
          labels: [],
        },
      });

      const planned: Date[] = [];
      for (const _ of days) {
        nowMs = service.list('company-1')[0]?.nextRunAt ?? 0;
        planned.push(new Date(nowMs));
        await service.tick('company-1');
      }

      expect(planned.map((date) => date.getDate())).toEqual(days);
      expect(planned.slice(1).map((date) => `${date.getHours()}:${date.getMinutes()}`)).toEqual([
        '2:30',
        '2:30',
      ]);
    },
  );

  it('leaves out what came due while its workspace was archived, and goes on after that', async () => {
    const minutes = 60_000;
    let nowMs = new Date('2026-04-22T08:00:00.000Z').getTime();
    const companiesRepo = createCompaniesRepo(ctx.db);
    const createTicket = vi.fn(async () => ({ ticketId: 'ticket-42' }));
    const service = createRoutineService({
      routinesRepo: createRoutinesRepo(ctx.db),
      companiesRepo,
      employeesRepo: createEmployeesRepo(ctx.db),
      createTicket,
      now: () => nowMs,
    });
    const createEvery = (intervalMinutes: number, enabled: boolean) =>
      service.create({
        companyId: 'company-1',
        name: `Every ${intervalMinutes}`,
        enabled,
        schedule: { triggerKind: 'interval', intervalMinutes },
        workConfig: {
          title: 'Sweep queue',
          description: '',
          assigneeId: 'employee-1',
          priority: 'medium',
          labels: [],
        },
      });
    const missed = createEvery(30, true);
    const ahead = createEvery(90, true);
    const off = createEvery(45, false);
    const start = nowMs;
    companiesRepo.archive('company-1');
    nowMs += 60 * minutes;

    service.skipMissed('company-1');
    companiesRepo.restore('company-1');

    expect(await service.tick('company-1')).toEqual([]);
    const next = new Map(service.list('company-1').map(({ id, nextRunAt }) => [id, nextRunAt]));
    expect([missed, ahead, off].map((id) => next.get(id))).toEqual([
      start + 90 * minutes,
      start + 90 * minutes,
      null,
    ]);
    nowMs += 30 * minutes;
    expect(await service.tick('company-1')).toHaveLength(2);
  });

  it('says so when the assignee has left, and lets the routine be turned off', async () => {
    const employeesRepo = createEmployeesRepo(ctx.db);
    const createTicket = vi.fn(async () => ({ ticketId: 'ticket-1' }));
    const service = createRoutineService({
      routinesRepo: createRoutinesRepo(ctx.db),
      companiesRepo: createCompaniesRepo(ctx.db),
      employeesRepo,
      createTicket,
    });
    const workConfig = {
      title: 'Sweep queue',
      description: '',
      assigneeId: 'employee-1',
      priority: 'medium',
      labels: [],
    } as const;
    const routineId = service.create({
      companyId: 'company-1',
      name: 'Sweep',
      schedule: { triggerKind: 'interval', intervalMinutes: 30 },
      workConfig: { ...workConfig, labels: [] },
    });
    // Firing takes a person off their routines. Earlier versions left them there.
    employeesRepo.updateStatus('employee-1', 'fired');

    await expect(service.runNow({ routineId })).rejects.toThrow(/no longer works here/);
    expect(createTicket).not.toHaveBeenCalled();
    expect(service.list('company-1')[0]?.lastRunMessage).toMatch(/Choose somebody else/);

    service.update({ routineId, enabled: false });
    expect(service.list('company-1')[0]?.enabled).toBe(false);
  });

  it('persists failed manual runs and rethrows the error', async () => {
    const service = createRoutineService({
      routinesRepo: createRoutinesRepo(ctx.db),
      companiesRepo: createCompaniesRepo(ctx.db),
      employeesRepo: createEmployeesRepo(ctx.db),
      createTicket: vi.fn(async () => {
        throw new Error('ticket path unavailable');
      }),
      now: () => 2_000,
    });

    const routineId = service.create({
      companyId: 'company-1',
      name: 'Manual Drill',
      enabled: false,
      schedule: { triggerKind: 'interval', intervalMinutes: 60 },
      workConfig: {
        title: 'Drill',
        description: '',
        assigneeId: null,
        priority: 'low',
        labels: [],
      },
    });

    await expect(service.runNow({ routineId })).rejects.toThrow('ticket path unavailable');

    const history = service.listRuns({ companyId: 'company-1', routineId });
    expect(history[0]).toEqual(
      expect.objectContaining({
        status: 'error',
        errorMessage: 'ticket path unavailable',
      }),
    );
  });
});
