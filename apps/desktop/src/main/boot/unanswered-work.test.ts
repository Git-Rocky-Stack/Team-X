import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUMAN_USER_ID } from '../db/human-user.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { type UnansweredWorkDeps, recoverUnansweredWork } from './unanswered-work.js';

describe('work left unanswered by the previous session', () => {
  let ctx: TestDbHandle;
  let repos: Omit<UnansweredWorkDeps, 'orchestrator' | 'bus'>;
  let companyId: string;
  let iris: string;
  let omar: string;
  let clock: number;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    clock = Date.now();
    ctx = await makeTestDb();
    repos = {
      companiesRepo: createCompaniesRepo(ctx.db),
      employeesRepo: createEmployeesRepo(ctx.db),
      threadsRepo: createThreadsRepo(ctx.db),
      messagesRepo: createMessagesRepo(ctx.db),
      ticketsRepo: createTicketsRepo(ctx.db),
    } as typeof repos;
    companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    iris = hire('Iris');
    omar = hire('Omar');
  });

  afterEach(() => {
    vi.useRealTimers();
    ctx.close();
  });

  function hire(name: string, isSystem = false): string {
    return repos.employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: name,
      roleMdSha: 'sha',
      level: 'ic',
      name,
      title: name,
      isSystem,
    });
  }

  function write(threadId: string, authorId: string, content = 'text'): string {
    vi.setSystemTime(++clock);
    const authorKind = authorId === HUMAN_USER_ID ? 'user' : 'employee';
    return repos.messagesRepo.append({ threadId, authorId, authorKind, content });
  }

  const openDm = (employeeId: string) =>
    repos.threadsRepo.getOrCreateDmThread({ companyId, employeeId, userId: HUMAN_USER_ID });

  function openTicket(assigneeId: string, status = 'open'): string {
    const threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: iris });
    repos.ticketsRepo.create({
      companyId,
      title: 'Ticket',
      status,
      assigneeId,
      reporterId: HUMAN_USER_ID,
      threadId,
    });
    return threadId;
  }

  function recover(): unknown[] {
    const enqueueChat = vi.fn(async () => undefined);
    recoverUnansweredWork({ ...repos, orchestrator: { enqueueChat }, bus: { emit: vi.fn() } });
    return enqueueChat.mock.calls.map(([args]: unknown[]) => args);
  }

  it('asks again for a message nobody answered, and only for that', () => {
    const waiting = openDm(iris);
    write(waiting, iris);
    const userMessageId = write(waiting, HUMAN_USER_ID);
    const answered = openDm(omar);
    write(answered, HUMAN_USER_ID);
    write(answered, omar);

    expect(recover()).toEqual([{ threadId: waiting, employeeId: iris, userMessageId }]);
  });

  it('leaves a message alone whose turn was stopped', () => {
    const threadId = openDm(iris);
    write(threadId, HUMAN_USER_ID);
    write(threadId, iris, '');
    expect(recover()).toEqual([]);
  });

  it('starts ticket work the assignee has not begun', () => {
    const fromPerson = openTicket(iris);
    const first = write(fromPerson, HUMAN_USER_ID);
    const fromColleague = openTicket(iris);
    const second = write(fromColleague, omar);

    expect(recover()).toEqual(
      expect.arrayContaining([
        { threadId: fromPerson, employeeId: iris, userMessageId: first },
        { threadId: fromColleague, employeeId: iris, userMessageId: second },
      ]),
    );
  });

  it('leaves done tickets and remarks of colleagues alone', () => {
    write(openTicket(iris, 'done'), HUMAN_USER_ID);
    const threadId = openTicket(iris);
    write(threadId, iris);
    write(threadId, omar);
    expect(recover()).toEqual([]);
  });

  it('gives nothing to a fired or a system employee', () => {
    write(openDm(hire('System', true)), HUMAN_USER_ID);
    write(openDm(iris), HUMAN_USER_ID);
    repos.employeesRepo.fire(iris);
    expect(recover()).toEqual([]);
  });
});
