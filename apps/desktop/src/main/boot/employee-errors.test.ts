import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { type EventBus, createEventBus } from '../orchestrator/event-bus.js';

import { recordEmployeeErrors } from './employee-errors.js';

describe('the error of an employee', () => {
  let ctx: TestDbHandle;
  let bus: EventBus;
  let companyId: string;
  let employeesRepo: ReturnType<typeof createEmployeesRepo>;
  let iris: string;

  const hire = (name: string) =>
    employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'ic',
      roleMdSha: 'sha',
      level: 'ic',
      name,
      title: 'Engineer',
    });
  const statusOf = (id: string) => employeesRepo.getById(id)?.status;
  const report = (type: 'work.started' | 'work.failed', payload: Record<string, unknown>) =>
    bus.emit({ type, companyId, actorId: 'orchestrator', actorKind: 'orchestrator', payload });
  const fail = (payload: Record<string, unknown> = {}) =>
    report('work.failed', { employeeId: iris, error: 'no key', ...payload });

  beforeEach(async () => {
    ctx = await makeTestDb();
    bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Alpha', slug: 'alpha' });
    employeesRepo = createEmployeesRepo(ctx.db);
    iris = hire('Iris');
    recordEmployeeErrors({ bus, employeesRepo });
  });

  afterEach(() => ctx.close());

  it('is stored when a turn fails, and stays until the next turn of that employee starts', () => {
    const bo = hire('Bo');
    fail();
    expect(statusOf(iris)).toBe('error');
    expect(statusOf(bo)).toBe('idle');

    report('work.started', { employeeId: bo });
    expect(statusOf(iris)).toBe('error');
    report('work.started', { employeeId: iris });
    expect(statusOf(iris)).toBe('idle');
  });

  it.each([
    ['was stopped', { stopped: true }],
    ['was stopped, in the words of v3.6.0', { error: 'Run canceled by user' }],
    ['ended because the app closed', { error: 'The app closed before this reply was finished.' }],
    ['was held back by a pause, a budget or an archived workspace', { heldBack: true }],
  ])('does not come from a turn that %s', (_name, payload) => {
    fail(payload);
    expect(statusOf(iris)).toBe('idle');

    // Neither says that the trouble from before is over.
    fail();
    fail(payload);
    expect(statusOf(iris)).toBe('error');
  });

  it('never brings back somebody who was fired', () => {
    employeesRepo.fire(iris);
    fail();
    report('work.started', { employeeId: iris });
    expect(statusOf(iris)).toBe('fired');
  });
});
