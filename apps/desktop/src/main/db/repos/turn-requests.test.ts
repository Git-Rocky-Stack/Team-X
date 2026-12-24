import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type TestDbHandle, makeTestDb } from '../test-helpers.js';

import { createCompaniesRepo } from './companies.js';
import { createEmployeesRepo } from './employees.js';
import { createMessagesRepo } from './messages.js';
import { createThreadsRepo } from './threads.js';
import { createTurnRequestsRepo } from './turn-requests.js';

describe('turn requests', () => {
  let ctx: TestDbHandle;
  let companyId: string;
  let requests: ReturnType<typeof createTurnRequestsRepo>;
  let employeeId: string;
  let threadId: string;

  beforeEach(async () => {
    ctx = await makeTestDb();
    requests = createTurnRequestsRepo(ctx.db);
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Acme', slug: 'acme' });
    employeeId = createEmployeesRepo(ctx.db).create({
      companyId,
      rolePackId: 'pack',
      roleId: 'swe',
      roleMdSha: 'sha',
      level: 'ic',
      name: 'Ada',
      title: 'Engineer',
    });
    threadId = createThreadsRepo(ctx.db).create({ companyId, kind: 'dm', createdBy: 'rocky' });
  });
  afterEach(() => ctx.close());

  const write = (content: string) =>
    createMessagesRepo(ctx.db).append({
      threadId,
      authorId: 'rocky',
      authorKind: 'user',
      content,
    });

  it('lists requests in the order they were made, each once', () => {
    const first = { kind: 'chat' as const, threadId, employeeId, messageId: write('one') };
    const second = { kind: 'agent-reply' as const, threadId, employeeId, messageId: write('two') };
    requests.add(first);
    requests.add(second);
    requests.add(first);
    const createdAt = expect.any(Number);
    expect(requests.list()).toEqual([
      { ...first, companyId, createdAt },
      { ...second, companyId, createdAt },
    ]);

    requests.remove(first);
    expect(requests.list()).toEqual([{ ...second, companyId, createdAt }]);
  });

  it('go with their workspace, and with an employee who leaves', () => {
    requests.add({ kind: 'chat', threadId, employeeId, messageId: write('one') });
    createEmployeesRepo(ctx.db).fire(employeeId);
    expect(requests.list()).toEqual([]);

    requests.add({ kind: 'chat', threadId, employeeId, messageId: write('two') });
    createCompaniesRepo(ctx.db).delete(companyId);
    expect(requests.list()).toEqual([]);
  });
});
