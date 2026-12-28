/** Deleting a parent row that other rows still point at. Foreign keys are on, as in the app. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runs, scheduleItems } from '../schema.js';
import { type TestDbHandle, makeTestDb } from '../test-helpers.js';

import { createCompaniesRepo } from './companies.js';
import { createEmployeesRepo } from './employees.js';
import { createGoalsRepo } from './goals.js';
import { createPendingDelegationsRepo } from './pending-delegations.js';
import { createProjectsRepo } from './projects.js';
import { createTicketsRepo } from './tickets.js';

describe('deleting a row that others refer to', () => {
  let ctx: TestDbHandle;
  let companies: ReturnType<typeof createCompaniesRepo>;
  let goals: ReturnType<typeof createGoalsRepo>;
  let projects: ReturnType<typeof createProjectsRepo>;
  let tickets: ReturnType<typeof createTicketsRepo>;
  let delegations: ReturnType<typeof createPendingDelegationsRepo>;

  beforeEach(async () => {
    ctx = await makeTestDb();
    companies = createCompaniesRepo(ctx.db);
    goals = createGoalsRepo(ctx.db);
    projects = createProjectsRepo(ctx.db);
    tickets = createTicketsRepo(ctx.db);
    delegations = createPendingDelegationsRepo(ctx.db);
  });
  afterEach(() => ctx.close());

  function seedCompany(slug: string) {
    const companyId = companies.create({ name: slug, slug });
    const employeeId = createEmployeesRepo(ctx.db).create({
      companyId,
      rolePackId: 'pack',
      roleId: 'swe',
      roleMdSha: 'sha',
      level: 'ic',
      name: 'Ada',
      title: 'Engineer',
    });
    const goalId = goals.create({ companyId, title: 'Launch' });
    const projectId = projects.create({ companyId, title: 'Site', goalId });
    const ticketId = tickets.create({
      companyId,
      title: 'Copy',
      reporterId: 'rocky',
      assigneeId: employeeId,
    });
    tickets.update(ticketId, { goalId });
    projects.linkTicket(projectId, ticketId);
    const delegationId = delegations.create({
      companyId,
      planId: 'plan',
      subtaskTitle: 'Write',
      assigneeId: employeeId,
      assigneeName: 'Ada',
      parentProjectId: projectId,
      score: 0.8,
      roleFit: 0.9,
      loadRatio: 0.2,
      availability: 1,
      pastPerformance: 0.7,
      reporterId: 'agent',
    });
    return { companyId, employeeId, goalId, projectId, ticketId, delegationId };
  }

  function insertRun(id: string, employeeId: string): void {
    ctx.db
      .insert(runs)
      .values({
        id,
        employeeId,
        provider: 'ollama',
        model: 'llama',
        startedAt: 1,
        status: 'success',
      })
      .run();
  }

  it('keeps the projects and tickets of a deleted goal', () => {
    const { goalId, projectId, ticketId } = seedCompany('acme');

    goals.delete(goalId);

    expect(goals.getById(goalId)).toBeNull();
    expect(projects.getById(projectId)?.goalId).toBeNull();
    expect(tickets.getById(ticketId)?.goalId).toBeNull();
  });

  it('keeps the delegations and tickets of a deleted project', () => {
    const { projectId, ticketId, delegationId } = seedCompany('acme');

    projects.delete(projectId);

    expect(projects.getById(projectId)).toBeNull();
    expect(delegations.getById(delegationId)?.parentProjectId).toBeNull();
    expect(tickets.getById(ticketId)).not.toBeNull();
  });

  it('deletes a workspace with waiting delegations and runs, and nothing of another', () => {
    const gone = seedCompany('gone');
    const kept = seedCompany('kept');
    insertRun('run-gone', gone.employeeId);
    insertRun('run-kept', kept.employeeId);
    const item = { title: 'Call', startsAt: 1, createdById: 'rocky', createdAt: 1, updatedAt: 1 };
    ctx.db
      .insert(scheduleItems)
      .values({ ...item, id: 'item', companyId: gone.companyId, ticketId: gone.ticketId })
      .run();

    companies.delete(gone.companyId);

    expect(companies.getById(gone.companyId)).toBeNull();
    expect(delegations.getById(gone.delegationId)).toBeNull();
    expect(delegations.getById(kept.delegationId)).not.toBeNull();
    expect(ctx.db.select({ id: runs.id }).from(runs).all()).toEqual([{ id: 'run-kept' }]);
  });
});
