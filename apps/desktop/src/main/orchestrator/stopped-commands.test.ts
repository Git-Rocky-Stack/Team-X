/** A turn or command that is stopped is over when its programs are, and says so when they may not be. */

import type { ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ProviderStreamFn } from '@team-x/provider-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { createEventBus } from './event-bus.js';
import { runCommand } from './execution/command-runner.js';

import { buildOrchestrator } from './index.js';

/** Holds the end of every program until the test lets it through, or says that it failed. */
const ending = vi.hoisted(() => ({
  asked: [] as Array<{ child: unknown; confirm: (gone: boolean) => void }>,
}));

vi.mock('../services/kill-process-tree.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../services/kill-process-tree.js')>();
  return {
    ...real,
    endProcessTree: (child: ChildProcess) =>
      new Promise<boolean>((resolve) => {
        const confirm = (gone: boolean) =>
          void real.endProcessTree(child).then(() => resolve(gone));
        ending.asked.push({ child, confirm });
      }),
  };
});

const MAY_STILL_RUN = /was told to end, but it or something it started may still be running\.$/;
const IDLE = "console.log('started'); setInterval(() => {}, 1000)";

let dir: string;
beforeEach(async () => {
  ending.asked.length = 0;
  dir = await mkdtemp(join(tmpdir(), 'teamx-stopped-'));
});
afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const askedToEnd = () =>
  vi.waitFor(() => {
    const [first] = ending.asked;
    if (!first) throw new Error('not asked yet');
    return first;
  }, 10_000);

describe('a command that is stopped', () => {
  async function stopCommand() {
    const stop = new AbortController();
    const settled = vi.fn();
    const result = runCommand({
      label: 'The command',
      file: process.execPath,
      args: ['-e', IDLE],
      cwd: dir,
      signal: stop.signal,
    });
    void result.then(settled);
    stop.abort();
    const { confirm } = await askedToEnd();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).not.toHaveBeenCalled();
    return { result, confirm };
  }

  it('is over once it has ended', async () => {
    const { result, confirm } = await stopCommand();
    confirm(true);
    expect(await result).toMatchObject({ success: false, error: 'The run was stopped.' });
  });

  it('says so when it may still be running', async () => {
    const { result, confirm } = await stopCommand();
    confirm(false);
    expect(await result).toMatchObject({
      success: false,
      error: expect.stringMatching(MAY_STILL_RUN),
    });
  });

  it('does not claim that a command was ended when only its time was up', async () => {
    const result = runCommand({
      label: 'The command',
      file: process.execPath,
      args: ['-e', IDLE],
      cwd: dir,
      timeoutMs: 50,
    });
    (await askedToEnd()).confirm(false);
    const { error } = await result;
    expect(error).toMatch(/^The command took longer than 0\.05 seconds\./);
    expect(error).toMatch(MAY_STILL_RUN);
    expect(error).not.toMatch(/was ended/);
  });
});

describe('a turn that is stopped while its command runs', () => {
  let ctx: TestDbHandle;
  beforeEach(async () => {
    ctx = await makeTestDb();
  });
  afterEach(() => ctx.close());

  /** Like the SDK: a tool call goes on by itself when the reply is broken off. */
  const callsShell: ProviderStreamFn = async function* ({ tools, signal }) {
    const shell = tools?.shell as {
      execute: (args: unknown, options: { abortSignal?: AbortSignal }) => Promise<unknown>;
    };
    const script = `require('node:fs').writeFileSync('pid', String(process.pid)); ${IDLE}`;
    void shell.execute(
      { command: process.execPath, args: ['-e', script] },
      { abortSignal: signal },
    );
    yield { delta: 'Running it' };
    await new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  };

  async function stopTurn() {
    const bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    const companiesRepo = createCompaniesRepo(ctx.db);
    const employeesRepo = createEmployeesRepo(ctx.db);
    const threadsRepo = createThreadsRepo(ctx.db);
    const messagesRepo = createMessagesRepo(ctx.db);
    const runsRepo = createRunsRepo(ctx.db);
    const companyId = companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
    const employeeId = employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'ceo',
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
    });
    const threadId = threadsRepo.create({ companyId, kind: 'dm', createdBy: employeeId });
    const orchestrator = buildOrchestrator({
      bus,
      messagesRepo,
      runsRepo,
      employeesRepo,
      companiesRepo,
      threadsRepo,
      turnRequestsRepo: createTurnRequestsRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      calcCost: () => '0',
      resolveSystemPrompt: async () => 'system',
      resolveProvider: async () => ({ providerName: 'p', model: 'm', stream: callsShell }),
      resolveToolAccess: () => ({
        allowed: [],
        denied: [],
        isPathAllowed: () => true,
        isLocalOnly: () => false,
      }),
      resolveExecutionWorkspace: () => dir,
      userDataDir: dir,
      slots: 2,
    });
    const userMessageId = messagesRepo.append({
      threadId,
      authorId: 'user',
      authorKind: 'user',
      content: 'hello',
    });
    const outcome = orchestrator.enqueueChat({ threadId, employeeId, userMessageId }).then(
      () => null,
      (err: Error) => err.name,
    );
    await vi.waitFor(async () => {
      if (!(await readFile(join(dir, 'pid'), 'utf-8'))) throw new Error('not started yet');
    }, 10_000);

    orchestrator.stopThread(threadId);
    const { confirm } = await askedToEnd();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const lastRun = () => runsRepo.listByEmployee(employeeId)[0];
    // Its next turn would share the folder with a command that still writes to it.
    expect(lastRun()?.status).toBe('running');
    return { confirm, outcome, lastRun };
  }

  it('is over once the command has ended', async () => {
    const { confirm, outcome, lastRun } = await stopTurn();
    confirm(true);
    expect(await outcome).toBe('AbortError');
    expect(lastRun()).toMatchObject({ status: 'cancelled', error: 'Run canceled by user' });
  }, 20_000);

  it('says so when the command may still be running', async () => {
    const { confirm, outcome, lastRun } = await stopTurn();
    confirm(false);
    expect(await outcome).toBe('AbortError');
    expect(lastRun()).toMatchObject({
      status: 'cancelled',
      error: expect.stringMatching(/^Run canceled by user\. The command was told to end/),
    });
  }, 20_000);
});
