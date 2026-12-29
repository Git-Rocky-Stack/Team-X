/** What a turn is once it is over: stopped, or failed. Only the stop itself decides, never the words of an error. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ProviderStreamFn } from '@team-x/provider-router';
import type { WorkFailedPayload } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { recordEmployeeErrors } from '../boot/employee-errors.js';
import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRunCheckpointsRepo } from '../db/repos/run-checkpoints.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createRuntimeProfilesRepo } from '../db/repos/runtime-profiles.js';
import { createRuntimeSessionsRepo } from '../db/repos/runtime-sessions.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { createTurnRequestsRepo } from '../db/repos/turn-requests.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createExternalRuntimeAdapters } from '../services/external-runtime-adapters.js';
import { createRunCheckpointService } from '../services/run-checkpoint-service.js';
import { createRuntimeAuditNormalizer } from '../services/runtime-audit-normalizer-service.js';
import { createRuntimeProfilesService } from '../services/runtime-profiles-service.js';
import { createRuntimeSessionService } from '../services/runtime-session-service.js';

import { createEventBus } from './event-bus.js';
import { isUserCancelledTurnError } from './turn-abort.js';

import { type BuildOrchestratorOptions, buildOrchestrator } from './index.js';

type ThreadKind = 'dm' | 'ticket' | 'proactive';

const failsWith = (error: Error): ProviderStreamFn =>
  async function* () {
    yield { delta: 'Let me see. ' };
    throw error;
  };

/** Answers half, and once its turn is broken off it fails with `error`. */
const breaksOffWith = (error?: Error): ProviderStreamFn =>
  async function* ({ signal }) {
    yield { delta: 'Let me see. ' };
    await new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(error ?? signal.reason), { once: true });
    });
  };

describe('the end of a turn', () => {
  let ctx: TestDbHandle;
  let dir: string;
  let bus: ReturnType<typeof createEventBus>;
  let employeesRepo: ReturnType<typeof createEmployeesRepo>;
  let companyId: string;
  let employeeId: string;

  beforeEach(async () => {
    ctx = await makeTestDb();
    dir = mkdtempSync(join(tmpdir(), 'teamx-turn-endings-'));
    bus = createEventBus({ repo: createEventsRepo(ctx.db) });
    employeesRepo = createEmployeesRepo(ctx.db);
    companyId = createCompaniesRepo(ctx.db).create({ name: 'Alpha', slug: 'alpha' });
    employeeId = employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'ceo',
      roleMdSha: 'sha',
      level: 'officer',
      name: 'Iris',
      title: 'CEO',
    });
    recordEmployeeErrors({ bus, employeesRepo });
  });

  afterEach(() => {
    ctx.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });

  /** An external runtime whose program is `script`, with its sessions and its log. */
  function runtimeOf(script: string): ProviderStreamFn {
    const file = join(dir, 'runtime.cjs');
    writeFileSync(file, script);
    const repo = createRuntimeProfilesRepo(ctx.db);
    const id = repo.create({
      companyId,
      name: 'Script',
      slug: 'script',
      kind: 'bash',
      configJson: JSON.stringify({ command: `"${process.execPath}" "${file}"` }),
    });
    const profile = createRuntimeProfilesService({ runtimeProfilesRepo: repo } as never)
      .list(companyId)
      .find((candidate) => candidate.id === id);
    const employee = employeesRepo.getById(employeeId);
    if (!profile || !employee) throw new Error('the runtime could not be set up');
    const runtimeAuditNormalizer = createRuntimeAuditNormalizer({ bus });
    const adapter = createExternalRuntimeAdapters({
      runtimeAuditNormalizer,
      runtimeSessionService: createRuntimeSessionService({
        runtimeSessionsRepo: createRuntimeSessionsRepo(ctx.db),
        runtimeAuditNormalizer,
      }),
    }).createResolvedProvider({ employee, profile });
    if (!adapter) throw new Error('the runtime has no way to be reached');
    return adapter.stream;
  }

  const eventsOf = <T>(type: string) =>
    bus
      .replaySince(0)
      .filter((event) => event.type === type)
      .map((event) => event.payload as T);

  /** The first words of a reply go only to those who listen, so nothing is asked of the log here. */
  const untilFirst = (what: string) =>
    new Promise<void>((resolve) => {
      bus.subscribe(({ type }) => type === what && resolve());
    });

  async function turn(
    stream: ProviderStreamFn,
    {
      kind = 'dm',
      readyAt,
      end = () => undefined,
      ...limits
    }: Partial<BuildOrchestratorOptions> & {
      kind?: ThreadKind;
      /** The event after which `end` is called. */
      readyAt?: 'token.delta' | 'runtime.execution.started';
      end?: (orchestrator: ReturnType<typeof buildOrchestrator>, threadId: string) => unknown;
    } = {},
  ) {
    const threadsRepo = createThreadsRepo(ctx.db);
    const messagesRepo = createMessagesRepo(ctx.db);
    const runsRepo = createRunsRepo(ctx.db);
    const checkpoints = createRunCheckpointService({
      runCheckpointsRepo: createRunCheckpointsRepo(ctx.db),
    } as never);
    const orchestrator = buildOrchestrator({
      bus,
      messagesRepo,
      runsRepo,
      employeesRepo,
      companiesRepo: createCompaniesRepo(ctx.db),
      threadsRepo,
      turnRequestsRepo: createTurnRequestsRepo(ctx.db),
      runInTransaction: (work) => ctx.db.transaction(work),
      calcCost: () => '0',
      resolveSystemPrompt: async () => 'system',
      resolveProvider: async () => ({ providerName: 'p', model: 'm', stream }),
      runCheckpointService: checkpoints,
      slots: 1,
      ...limits,
    });
    const threadId = threadsRepo.create({ companyId, kind, createdBy: employeeId });
    const userMessageId = messagesRepo.append({
      threadId,
      authorId: 'rocky',
      authorKind: 'user',
      content: 'hello',
    });
    const isReady = readyAt === undefined ? undefined : untilFirst(readyAt);
    const outcome = orchestrator.enqueueChat({ threadId, employeeId, userMessageId }).then(
      () => null,
      (err: Error) => err,
    );
    await isReady;
    await end(orchestrator, threadId);
    const error = await outcome;
    const [run] = runsRepo.listByEmployee(employeeId);
    const [session] = createRuntimeSessionsRepo(ctx.db).listByCompany(companyId);
    return {
      error,
      run: { status: run?.status, error: run?.error },
      failed: eventsOf<WorkFailedPayload>('work.failed').map(({ error: reason, stopped }) => ({
        error: reason,
        stopped,
      })),
      employee: employeesRepo.getById(employeeId)?.status,
      checkpoints: checkpoints.listByThread({ companyId, threadId }),
      session: session && { status: session.status, failureReason: session.failureReason },
      runtimeLog: eventsOf<{ status: string; message: string }>('runtime.execution.failed').map(
        ({ status, message }) => ({ status, message }),
      ),
    };
  }

  describe('is a failure when nobody stopped it, whatever the error says', () => {
    it.each<[string, Error]>([
      ['a connection that broke', new Error('Cannot connect to API: read ECONNABORTED')],
      ['a server that gave up', new Error('context canceled')],
      ['a request that ended itself', new DOMException('This operation was aborted', 'AbortError')],
    ])('%s', async (_what, error) => {
      const ended = await turn(failsWith(error));
      const reason = error.message;
      expect(ended).toMatchObject({
        run: { status: 'error', error: reason },
        failed: [{ error: reason, stopped: undefined }],
        employee: 'error',
        checkpoints: [],
      });
      expect(isUserCancelledTurnError(ended.error)).toBe(false);
    });

    it('a runtime that crashed', async () => {
      const lastWords = 'FATAL ERROR: JavaScript heap out of memory\nAborted (core dumped)';
      const ended = await turn(
        runtimeOf(`process.stderr.write(${JSON.stringify(lastWords)}, () => process.exit(134));`),
      );
      expect(ended).toMatchObject({
        run: { status: 'error', error: lastWords },
        failed: [{ error: lastWords, stopped: undefined }],
        employee: 'error',
        checkpoints: [],
        session: { status: 'failed', failureReason: lastWords },
        runtimeLog: [{ status: 'failed', message: lastWords }],
      });
    });

    it('a runtime that ran out of time', async () => {
      const ended = await turn(runtimeOf('setInterval(() => undefined, 1000);'), {
        runTimeoutMs: 400,
      });
      const reason = 'provider timed out before completing reply';
      expect(ended).toMatchObject({
        run: { status: 'error', error: reason },
        employee: 'error',
        session: { status: 'failed', failureReason: reason },
        runtimeLog: [{ status: 'failed', message: reason }],
      });
    });
  });

  describe('leaves a checkpoint to go on from when its time ran out', () => {
    const calls = (...toolNames: string[]): ProviderStreamFn =>
      async function* (input) {
        for (const toolName of toolNames) {
          yield { toolCall: { toolCallId: toolName, toolName, args: {} } };
        }
        yield* breaksOffWith()(input);
      };

    it.each([
      [
        'and names the tool that took it',
        calls('shell'),
        'The turn took longer than two minutes, and the tool "shell" was still running.',
        'other',
      ],
      [
        'and names both tools that took it',
        calls('shell', 'git'),
        'The turn took longer than two minutes, and these tools were still running: "shell", "git".',
        'other',
      ],
      [
        'and names the provider that took it',
        breaksOffWith(),
        'provider timed out before completing reply',
        'provider',
      ],
    ])('%s', async (_what, stream, summary, kind) => {
      const ended = await turn(stream, { runTimeoutMs: 60 });
      expect(ended).toMatchObject({
        run: { status: 'error', error: summary },
        employee: 'error',
        checkpoints: [
          {
            checkpointKind: 'timeout',
            progressSummary: 'Run timed out before the reply completed.',
            blockers: [{ kind, refId: null, summary }],
            nextAction: 'Retry the run from the latest checkpoint.',
          },
        ],
      });
    });

    it('and none for another failure, whatever its error says', async () => {
      const failure = new Error('ffmpeg is not installed');
      const { error, checkpoints, employee } = await turn(failsWith(failure));
      expect({ error, checkpoints, employee }).toEqual({
        error: failure,
        checkpoints: [],
        employee: 'error',
      });
    });
  });

  describe('is a stop when somebody stopped it, whatever the error says', () => {
    const stopped = {
      run: { status: 'cancelled', error: 'Run canceled by user' },
      failed: [{ error: 'Run canceled by user', stopped: true }],
      employee: 'idle',
      checkpoints: [{ checkpointKind: 'stopped' }],
    };

    it.each<[string, ThreadKind, Error | undefined]>([
      ['a chat', 'dm', undefined],
      ['a ticket', 'ticket', undefined],
      ['work of Proactive Mode', 'proactive', undefined],
      ['a chat whose provider fails in its own words', 'dm', new Error('socket hang up')],
    ])('%s', async (_what, kind, error) => {
      const ended = await turn(breaksOffWith(error), {
        kind,
        readyAt: 'token.delta',
        end: (orchestrator, threadId) => orchestrator.stopThread(threadId),
      });
      expect(ended).toMatchObject(stopped);
      expect(isUserCancelledTurnError(ended.error)).toBe(true);
    });

    it('a turn of a runtime', async () => {
      const ended = await turn(runtimeOf('setInterval(() => undefined, 1000);'), {
        readyAt: 'runtime.execution.started',
        end: (orchestrator, threadId) => orchestrator.stopThread(threadId),
      });
      expect(ended).toMatchObject({
        run: stopped.run,
        failed: stopped.failed,
        employee: 'idle',
        session: { status: 'ended', failureReason: null },
        runtimeLog: [{ status: 'ended', message: 'Run canceled by user' }],
      });
    });

    it('a turn of a runtime that the app closes on', async () => {
      const ended = await turn(runtimeOf('setInterval(() => undefined, 1000);'), {
        readyAt: 'runtime.execution.started',
        end: (orchestrator) => orchestrator.shutdown(),
      });
      const reason = 'The app closed before this reply was finished.';
      expect(ended).toMatchObject({
        run: { status: 'cancelled', error: reason },
        failed: [{ error: reason, stopped: true }],
        employee: 'idle',
        session: { status: 'ended', failureReason: null },
        runtimeLog: [{ status: 'ended', message: reason }],
      });
    });
  });
});
