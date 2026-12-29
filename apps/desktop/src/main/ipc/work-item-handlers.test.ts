/** Goals, projects and tickets over a real database: what a request may carry, and whose rows it may name. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createGoalsRepo } from '../db/repos/goals.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createOrgEdgesRepo } from '../db/repos/orgchart.js';
import { createProjectsRepo } from '../db/repos/projects.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketAttachmentsRepo } from '../db/repos/ticket-attachments.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createVaultRepo } from '../db/repos/vault.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

const SWE = { sha256: 'sha', frontmatter: { id: 'swe', name: 'Engineer', level: 'ic' } };

describe('goal, project and ticket handlers', () => {
  let ctx: TestDbHandle;
  let api: ReturnType<typeof createIpcHandlers>;
  let employees: ReturnType<typeof createEmployeesRepo>;
  let tickets: ReturnType<typeof createTicketsRepo>;
  let vault: ReturnType<typeof createVaultRepo>;
  let acme: Workspace;
  let other: Workspace;
  const enqueueChat = vi.fn(async () => undefined);

  interface Workspace {
    companyId: string;
    employeeId: string;
    goalId: string;
    projectId: string;
    ticketId: string;
    fileId: string;
  }

  beforeEach(async () => {
    ctx = await makeTestDb();
    employees = createEmployeesRepo(ctx.db);
    tickets = createTicketsRepo(ctx.db);
    vault = createVaultRepo(ctx.db);
    const goals = createGoalsRepo(ctx.db);
    const projects = createProjectsRepo(ctx.db);
    const companies = createCompaniesRepo(ctx.db);
    api = createIpcHandlers({
      companiesRepo: companies,
      employeesRepo: employees,
      goalsRepo: goals,
      projectsRepo: projects,
      ticketsRepo: tickets,
      ticketAttachmentsRepo: createTicketAttachmentsRepo(ctx.db),
      threadsRepo: createThreadsRepo(ctx.db),
      messagesRepo: createMessagesRepo(ctx.db),
      orgEdgesRepo: createOrgEdgesRepo(ctx.db),
      roleLookup: { getSpec: (id: string) => (id === 'swe' ? SWE : undefined) },
      vaultService: { get: (id: string) => vault.getById(id) },
      orchestrator: { enqueueChat },
      bus: { emit: vi.fn() },
    } as unknown as IpcHandlerDeps);

    const seed = (slug: string): Workspace => {
      const companyId = companies.create({ name: slug, slug });
      return {
        companyId,
        employeeId: hire(companyId, 'Ada'),
        goalId: goals.create({ companyId, title: 'Goal' }),
        projectId: projects.create({ companyId, title: 'Project' }),
        ticketId: tickets.create({ companyId, title: 'Ticket', reporterId: 'rocky' }),
        fileId: vault.create({
          companyId,
          filename: 'a.md',
          originalName: 'a.md',
          mimeType: 'text/markdown',
          sizeBytes: 1,
          sha256: 'sha',
          vaultPath: 'aa/a.md',
          uploadedBy: 'rocky',
        }),
      };
    };
    acme = seed('acme');
    other = seed('other');
  });
  afterEach(() => ctx.close());

  const hire = (companyId: string, name: string) =>
    employees.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'swe',
      roleMdSha: 'sha',
      level: 'ic',
      name,
      title: 'Engineer',
    });

  describe('values of the wrong type are refused before anything is written', () => {
    type Channel =
      | 'goalsCreate'
      | 'goalsUpdate'
      | 'projectsCreate'
      | 'projectsUpdate'
      | 'ticketsCreate'
      | 'ticketsUpdate';
    const cases: [Channel, Record<string, unknown>, string][] = [
      ['goalsCreate', { description: 5 }, 'goals.create: description must be text'],
      ['goalsCreate', { targetDate: '2026' }, 'goals.create: targetDate must be a date'],
      ['goalsUpdate', { title: ' ' }, 'goals.update: title is required'],
      ['goalsUpdate', { status: 'done' }, 'goals.update: status must be one of'],
      ['goalsUpdate', { progressPct: 140 }, 'goals.update: progressPct must be a number from 0'],
      ['projectsCreate', { goalId: { id: 1 } }, 'projects.create: goalId must be an id or null'],
      ['projectsCreate', { leadId: 7 }, 'projects.create: leadId must be an id or null'],
      ['projectsCreate', { priority: 'urgent' }, 'projects.create: priority must be one of'],
      ['projectsUpdate', { targetDate: Number.NaN }, 'projects.update: targetDate must be a date'],
      ['projectsUpdate', { status: 'open' }, 'projects.update: status must be one of'],
      ['ticketsCreate', { labelsJson: '{' }, 'tickets.create: labelsJson must be a JSON list'],
      ['ticketsCreate', { slaHours: -1 }, 'tickets.create: slaHours must be a number from 0'],
      ['ticketsCreate', { assigneeId: 3 }, 'tickets.create: assigneeId must be an id or null'],
      ['ticketsUpdate', { status: 'finished' }, 'tickets.update: status must be one of'],
      ['ticketsUpdate', { title: 9 }, 'tickets.update: title must be text'],
    ];

    it.each(cases)('%s %j', async (channel, fields, message) => {
      const base = channel.endsWith('Create')
        ? { companyId: acme.companyId, title: 'New' }
        : { goalId: acme.goalId, projectId: acme.projectId, ticketId: acme.ticketId };
      const send = api[channel] as (req: unknown) => Promise<unknown>;
      // projects.update takes a goalId of its own, so the base must not carry one there.
      const request = channel === 'projectsUpdate' ? { projectId: acme.projectId } : base;
      await expect(send({ ...request, ...fields })).rejects.toThrow(message);
      expect(tickets.listByCompany(acme.companyId)).toHaveLength(1);
    });
  });

  describe('rows of another workspace are refused', () => {
    const notHere = 'in this workspace';

    it('as the assignee of a ticket', async () => {
      const { companyId, ticketId } = acme;
      const assigneeId = other.employeeId;
      await expect(api.ticketsCreate({ companyId, title: 'New', assigneeId })).rejects.toThrow();
      await expect(api.ticketsAssign({ ticketId, assigneeId })).rejects.toThrow();
      expect(tickets.listByCompany(companyId)).toHaveLength(1);
      expect(tickets.getById(ticketId)?.assigneeId).toBeNull();
      expect(enqueueChat).not.toHaveBeenCalled();
    });

    it('as an attachment', async () => {
      const { ticketId } = acme;
      await expect(api.ticketsAttachFile({ ticketId, fileId: other.fileId })).rejects.toThrow(
        notHere,
      );
      await expect(api.ticketsAttachFile({ ticketId, fileId: 'gone' })).rejects.toThrow(notHere);
      await expect(api.ticketsAttachFile({ ticketId, fileId: acme.fileId })).resolves.toBeDefined();
    });

    it('as the ticket, goal or lead of a project', async () => {
      const { companyId, projectId } = acme;
      const { goalId, employeeId: leadId, ticketId } = other;
      await expect(api.projectsLinkTicket({ projectId, ticketId })).rejects.toThrow(notHere);
      await expect(api.projectsCreate({ companyId, title: 'P', goalId })).rejects.toThrow(notHere);
      await expect(api.projectsCreate({ companyId, title: 'P', leadId })).rejects.toThrow(notHere);
      await expect(api.projectsUpdate({ projectId, goalId })).rejects.toThrow(notHere);
      await expect(api.projectsUpdate({ projectId, leadId })).rejects.toThrow(notHere);
    });
  });

  it('recalculates a goal when a project is added to it', async () => {
    const { companyId, goalId } = acme;
    const { projectId } = await api.projectsCreate({ companyId, title: 'First', goalId });
    await api.projectsUpdate({ projectId, status: 'completed' });
    expect((await api.goalsGet({ goalId })).progressPct).toBe(100);

    await api.projectsCreate({ companyId, title: 'Second', goalId });

    expect((await api.goalsGet({ goalId })).progressPct).toBe(50);
  });

  describe('hiring someone under a manager', () => {
    const request = (managerId: unknown) =>
      ({ companyId: acme.companyId, roleId: 'swe', name: 'Bo', managerId }) as never;

    it('puts them on the org chart', async () => {
      const lead = employees.create({
        companyId: acme.companyId,
        rolePackId: 'pack',
        roleId: 'lead',
        roleMdSha: 'sha',
        level: 'lead',
        name: 'Lin',
        title: 'Lead',
      });
      const { employeeId } = await api.employeesCreate(request(lead));
      const { edges } = await api.orgchartGet({ companyId: acme.companyId });
      expect(edges).toEqual([expect.objectContaining({ managerId: lead, reportId: employeeId })]);
    });

    it('hires nobody when the manager cannot have them', async () => {
      await expect(api.employeesCreate(request(acme.employeeId))).rejects.toThrow(
        'Ada is not senior enough to manage Bo.',
      );
      await expect(api.employeesCreate(request(other.employeeId))).rejects.toThrow(
        'share a company',
      );
      await expect(api.employeesCreate(request(7))).rejects.toThrow('managerId must be an id');
      expect(employees.listByCompany(acme.companyId)).toHaveLength(1);
    });
  });

  describe('someone who was fired', () => {
    it('takes no new work and no changes, and keeps the projects they finished', async () => {
      const { companyId, employeeId, ticketId, projectId } = acme;
      await api.projectsUpdate({ projectId, leadId: employeeId, status: 'completed' });
      await api.employeesFire({ employeeId });

      const gone = 'Ada no longer works here';
      const assigneeId = employeeId;
      await expect(api.ticketsAssign({ ticketId, assigneeId })).rejects.toThrow(gone);
      await expect(api.employeesUpdate({ employeeId, name: 'Bo' })).rejects.toThrow(gone);
      await expect(api.employeesSetManager({ employeeId, managerId: null })).rejects.toThrow(gone);
      const leadId = employeeId;
      await expect(api.projectsCreate({ companyId, title: 'P', leadId })).rejects.toThrow(gone);
      // The project form sends the lead it was opened with.
      await expect(api.projectsUpdate({ projectId, leadId, title: 'Done' })).resolves.toBe(
        undefined,
      );
      expect((await api.projectsGet({ projectId })).lead?.name).toBe('Ada');
    });

    it('is left out of the list unless asked for, and cannot be fired twice', async () => {
      const { companyId, employeeId } = acme;
      await api.employeesFire({ employeeId });

      expect(await api.employeesList({ companyId })).toEqual([]);
      const all = await api.employeesList({ companyId, includeFired: true });
      expect(all).toMatchObject([{ name: 'Ada', status: 'fired' }]);
      await expect(api.employeesFire({ employeeId })).rejects.toThrow('no longer works here');
    });
  });

  it('names the Copilot only where past work is named', async () => {
    const { companyId } = acme;
    const system = { companyId, rolePackId: 'strategia-official', roleMdSha: 'x', level: 'ic' };
    const copilots = ['Team-X Copilot', 'Team-X Copilot (analyzer)'].map((name) =>
      employees.create({
        ...system,
        roleId: name === 'Team-X Copilot' ? 'system-agent' : 'system-copilot',
        name,
        title: name,
        isSystem: true,
      }),
    );
    const listed = async (options: { includeFired?: boolean; includeCopilot?: boolean }) =>
      (await api.employeesList({ companyId, ...options })).map(({ id, name }) => ({ id, name }));

    const people = [{ id: acme.employeeId, name: 'Ada' }];
    expect(await listed({})).toEqual(people);
    expect(await listed({ includeFired: true })).toEqual(people);
    expect(await listed({ includeFired: true, includeCopilot: true })).toEqual([
      ...people,
      ...copilots.map((id) => ({ id, name: 'Copilot' })),
    ]);
  });
});
