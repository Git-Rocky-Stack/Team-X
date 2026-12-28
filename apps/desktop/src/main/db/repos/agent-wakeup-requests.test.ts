import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type TestDbHandle, makeTestDb } from '../test-helpers.js';

import { createAgentWakeupRequestsRepo } from './agent-wakeup-requests.js';
import { createCompaniesRepo } from './companies.js';
import { createEmployeesRepo } from './employees.js';

const DAY = 86_400_000;

describe('agent wakeup requests', () => {
  let ctx: TestDbHandle;
  let wakeups: ReturnType<typeof createAgentWakeupRequestsRepo>;
  let companyId: string;
  let id: string;

  beforeEach(async () => {
    ctx = await makeTestDb();
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 1), toFake: ['Date'] });
    wakeups = createAgentWakeupRequestsRepo(ctx.db);
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Acme', slug: 'acme' });
    const agentId = createEmployeesRepo(ctx.db).create({
      companyId,
      rolePackId: 'strategia-official',
      roleId: 'swe',
      roleMdSha: 'sha',
      level: 'ic',
      name: 'Ada',
      title: 'Engineer',
      toolsAllowed: [],
      toolsDenied: [],
    });
    id = wakeups.create({ companyId, agentId, triggerType: 'manual' });
  });
  afterEach(() => {
    vi.useRealTimers();
    ctx.close();
  });

  const failAndWait = () => {
    const delay = wakeups.markAsFailedWithRetry(id, 'no provider');
    vi.setSystemTime(Date.now() + DAY);
    return delay;
  };
  const dueForRetry = () => wakeups.listFailedDueForRetry(companyId).map((row) => row.id);

  it('retries a failed wakeup three times, then gives up for good', () => {
    for (let attempt = 1; attempt < 4; attempt += 1) {
      expect(failAndWait()).toBeGreaterThan(0);
      expect(dueForRetry()).toEqual([id]);
      expect(wakeups.listCompaniesWithDueWork()).toEqual([companyId]);
    }
    expect(failAndWait()).toBeNull();
    expect(dueForRetry()).toEqual([]);
    expect(wakeups.listCompaniesWithDueWork()).toEqual([]);
  });

  it('leaves alone a wakeup that an older version gave up on but kept a retry time for', () => {
    wakeups.update(id, { status: 'failed', attemptCount: 4, nextRetryAt: Date.now() - DAY });
    expect(dueForRetry()).toEqual([]);
    expect(wakeups.listCompaniesWithDueWork()).toEqual([]);
  });

  it('cancels a wakeup that is waiting, or waiting for another try', () => {
    failAndWait();
    wakeups.cancel(id);
    expect(wakeups.getById(id)?.status).toBe('cancelled');
    expect(dueForRetry()).toEqual([]);
  });

  it('does not rewrite how a finished wakeup ended', () => {
    wakeups.markAsCompleted(id, {});
    wakeups.cancel(id);
    expect(wakeups.getById(id)?.status).toBe('completed');
  });
});
