import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agentWakeupRequests,
  employeeRuntimeBindings,
  routines,
  runtimeProfiles,
  scheduleItems,
  ticketCheckouts,
} from '../schema.js';
import { type TestDbHandle, makeTestDb } from '../test-helpers.js';

import { createAgentWakeupRequestsRepo } from './agent-wakeup-requests.js';
import { createCompaniesRepo } from './companies.js';
import { createEmployeesRepo } from './employees.js';
import { createOrgEdgesRepo } from './orgchart.js';
import { createProjectsRepo } from './projects.js';
import { createTicketsRepo } from './tickets.js';

describe('employees repo: fire', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let employees: ReturnType<typeof createEmployeesRepo>;
  let tickets: ReturnType<typeof createTicketsRepo>;
  let orgEdges: ReturnType<typeof createOrgEdgesRepo>;

  beforeEach(async () => {
    ctx = await makeTestDb();
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Acme', slug: 'acme' });
    employees = createEmployeesRepo(ctx.db);
    tickets = createTicketsRepo(ctx.db);
    orgEdges = createOrgEdgesRepo(ctx.db);
  });
  afterEach(() => ctx.close());

  const hire = (name: string) =>
    employees.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'swe',
      roleMdSha: 'sha',
      level: 'ic',
      name,
      title: 'Engineer',
    });
  const fileTicket = (title: string, assigneeId: string) =>
    tickets.create({ companyId, title, assigneeId, reporterId: 'rocky' });
  const assigneeOf = (ticketId: string) => tickets.getById(ticketId)?.assigneeId;
  const managerOf = (reportId: string) => orgEdges.getByReport(reportId)?.managerId ?? null;
  const namesOf = (rows: { name: string }[]) => rows.map((row) => row.name).sort();

  it('keeps the row, leaves it out of every list, and frees the name', () => {
    const ada = hire('Ada');
    hire('Grace');

    employees.fire(ada);

    expect(employees.getById(ada)).toMatchObject({ name: 'Ada', status: 'fired' });
    expect(namesOf(employees.listByCompany(companyId))).toEqual(['Grace']);
    expect(namesOf(employees.listVisibleByCompany(companyId))).toEqual(['Grace']);
    expect(namesOf(employees.listVisibleByCompany(companyId, { includeFired: true }))).toEqual([
      'Ada',
      'Grace',
    ]);

    hire('Ada');
    expect(namesOf(employees.listByCompany(companyId))).toEqual(['Ada', 'Grace']);
  });

  it('unassigns open tickets and leaves finished ones as they were', () => {
    const ada = hire('Ada');
    const grace = hire('Grace');
    const open = fileTicket('Open', ada);
    const blocked = fileTicket('Blocked', ada);
    tickets.update(blocked, { status: 'blocked' });
    const done = fileTicket('Done', ada);
    tickets.close(done);
    const other = fileTicket('Other', grace);

    employees.fire(ada);

    expect(assigneeOf(open)).toBeNull();
    expect(assigneeOf(blocked)).toBeNull();
    expect(assigneeOf(done)).toBe(ada);
    expect(assigneeOf(other)).toBe(grace);
  });

  it('moves the reports up to the manager of the person fired', () => {
    const [ceo, lead, dev] = [hire('Ceo'), hire('Lead'), hire('Dev')];
    orgEdges.setManager({ companyId, managerId: ceo, reportId: lead });
    orgEdges.setManager({ companyId, managerId: lead, reportId: dev });

    employees.fire(lead);

    expect(managerOf(dev)).toBe(ceo);
    expect(managerOf(lead)).toBeNull();
  });

  it('leaves the reports without a manager when there is nobody above', () => {
    const [ceo, lead] = [hire('Ceo'), hire('Lead')];
    orgEdges.setManager({ companyId, managerId: ceo, reportId: lead });

    employees.fire(ceo);

    expect(managerOf(lead)).toBeNull();
  });

  it('takes the person off projects and planned work that are not finished', () => {
    const ada = hire('Ada');
    const projects = createProjectsRepo(ctx.db);
    const live = projects.create({ companyId, title: 'Live', leadId: ada, status: 'active' });
    const past = projects.create({ companyId, title: 'Past', leadId: ada, status: 'completed' });
    const now = Date.now();
    const item = { companyId, startsAt: now, createdById: 'rocky', createdAt: now, updatedAt: now };
    ctx.db
      .insert(scheduleItems)
      .values([
        { ...item, id: 'planned', title: 'Planned', assigneeId: ada },
        { ...item, id: 'past', title: 'Past', assigneeId: ada, status: 'completed' },
      ])
      .run();

    employees.fire(ada);

    expect(projects.getById(live)?.leadId).toBeNull();
    expect(projects.getById(past)?.leadId).toBe(ada);
    const items = ctx.db.select().from(scheduleItems).all();
    expect(Object.fromEntries(items.map((row) => [row.id, row.assigneeId]))).toEqual({
      planned: null,
      past: ada,
    });
  });

  it('takes the person off their routines and changes nothing else in them', () => {
    const [ada, grace] = [hire('Ada'), hire('Grace')];
    const routine = (id: string, assigneeId: string) => ({
      id,
      companyId,
      name: id,
      slug: id,
      triggerKind: 'daily',
      workConfigJson: JSON.stringify({ title: 'Triage', labels: ['a'], assigneeId }),
      createdAt: 1,
      updatedAt: 1,
    });
    ctx.db
      .insert(routines)
      .values([routine('hers', ada), routine('other', grace)])
      .run();

    employees.fire(ada);

    const configs = ctx.db.select().from(routines).all();
    expect(
      Object.fromEntries(configs.map((row) => [row.id, JSON.parse(row.workConfigJson)])),
    ).toEqual({
      hers: { title: 'Triage', labels: ['a'], assigneeId: null },
      other: { title: 'Triage', labels: ['a'], assigneeId: grace },
    });
  });

  it('stops work that was waiting for them', () => {
    const ada = hire('Ada');
    const ticketId = fileTicket('Open', ada);
    const wakeups = createAgentWakeupRequestsRepo(ctx.db);
    const waiting = wakeups.create({ companyId, agentId: ada, triggerType: 'manual' });
    const now = Date.now();
    ctx.db
      .insert(ticketCheckouts)
      .values({
        id: 'lease',
        companyId,
        ticketId,
        employeeId: ada,
        claimedAt: now,
        expiresAt: now + 60_000,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    ctx.db
      .insert(runtimeProfiles)
      .values({
        id: 'profile',
        companyId,
        name: 'Codex',
        slug: 'codex',
        kind: 'codex-cli',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    ctx.db
      .insert(employeeRuntimeBindings)
      .values({
        id: 'binding',
        companyId,
        employeeId: ada,
        runtimeProfileId: 'profile',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    employees.fire(ada);

    const wakeup = ctx.db
      .select()
      .from(agentWakeupRequests)
      .where(eq(agentWakeupRequests.id, waiting))
      .get();
    expect(wakeup?.status).toBe('cancelled');
    const lease = ctx.db.select().from(ticketCheckouts).get();
    expect(lease).toMatchObject({ status: 'released', releasedAt: expect.any(Number) });
    expect(ctx.db.select().from(employeeRuntimeBindings).all()).toEqual([]);
  });

  it('does nothing for an unknown id or someone already fired', () => {
    const ada = hire('Ada');
    employees.fire(ada);
    expect(() => employees.fire(ada)).not.toThrow();
    expect(() => employees.fire('nobody')).not.toThrow();
  });
});
