/**
 * runAgent integration tests.
 *
 * The test stack is intentionally as close to production wiring as the
 * sql.js test database allows: real bus, real events repo, real messages
 * repo, real runs repo, real company/employee/thread rows seeded via the
 * existing factory repos. Only the LLM provider is faked — that's the
 * boundary T30 is built around.
 *
 * Why integration over a mock-everything unit test:
 * runAgent's whole job is to coordinate four collaborators (bus, messages,
 * runs, provider). Mocking all four would prove only that runAgent calls
 * the methods we wrote into runAgent — a tautology. Wiring real repos
 * proves the resulting database and event log actually look like what the
 * renderer will see in production.
 */

import type {
  ProviderStreamEvent,
  ProviderStreamFn,
  StreamMessage,
  StreamUsage,
} from '@team-x/provider-router';
import type {
  DashboardEvent,
  TokenDeltaPayload,
  WorkCompletedPayload,
  WorkStartedPayload,
} from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmployeesRepo } from '../db/repos/employees.js';
import { createEventsRepo } from '../db/repos/events.js';
import { createMessagesRepo } from '../db/repos/messages.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createThreadsRepo } from '../db/repos/threads.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { MayStillRunError } from '../services/kill-process-tree.js';

import { createEventBus } from './event-bus.js';
import { runAgent } from './run-agent.js';
import { AppClosingError } from './turn-abort.js';
import type { CostCalculator } from './turn-bill.js';
import {
  MAX_TOOL_RESULT_REPLY_CHARS,
  TOOL_RESULT_TRUNCATION_MARKER,
  capToolResultString,
} from './turn-replies.js';

interface Fixture {
  ctx: TestDbHandle;
  bus: ReturnType<typeof createEventBus>;
  /** Everything the bus sent out, live-only events included. */
  seen: DashboardEvent[];
  messages: ReturnType<typeof createMessagesRepo>;
  runs: ReturnType<typeof createRunsRepo>;
  events: ReturnType<typeof createEventsRepo>;
  companyId: string;
  employeeId: string;
  threadId: string;
  calcCost: CostCalculator;
  /** Capture every cost-calc invocation so tests can assert routing. */
  costCalls: Array<Parameters<CostCalculator>[0]>;
}

async function buildFixture(): Promise<Fixture> {
  const ctx = await makeTestDb();
  const companies = createCompaniesRepo(ctx.db);
  const employees = createEmployeesRepo(ctx.db);
  const threads = createThreadsRepo(ctx.db);
  const messages = createMessagesRepo(ctx.db);
  const runs = createRunsRepo(ctx.db);
  const events = createEventsRepo(ctx.db);
  const bus = createEventBus({ repo: events });
  const seen: DashboardEvent[] = [];
  bus.subscribe((event) => seen.push(event));

  const companyId = companies.create({
    name: 'Strategia-X',
    slug: 'strategia-x',
    settings: { mission: 'm', values: ['q'] },
  });
  const employeeId = employees.create({
    companyId,
    rolePackId: 'strategia-official',
    roleId: 'ceo',
    roleMdSha: 'sha-test',
    level: 'officer',
    name: 'Iris',
    title: 'CEO',
  });
  const threadId = threads.create({
    companyId,
    kind: 'dm',
    createdBy: employeeId,
  });

  const costCalls: Fixture['costCalls'] = [];
  const calcCost: CostCalculator = (args) => {
    costCalls.push(args);
    // Deterministic synthetic price: $0.001 per prompt token + $0.002 per
    // completion token. Returned as a string since the runs.costUsd
    // column is stored as a decimal string.
    const usd = args.promptTokens * 0.001 + args.completionTokens * 0.002;
    return usd.toFixed(6);
  };

  return {
    ctx,
    bus,
    seen,
    messages,
    runs,
    events,
    companyId,
    employeeId,
    threadId,
    calcCost,
    costCalls,
  };
}

/**
 * Build a fake provider stream factory that yields the supplied deltas
 * followed by a `done` chunk with the supplied usage. Mirrors the
 * ProviderStreamFn contract: an async generator that emits
 * `{ delta }` and `{ done, usage }` records — `streamAgent` normalizes
 * those into `{ kind: 'delta' | 'done' }` chunks.
 */
function fakeProvider(deltas: string[], usage: StreamUsage): ProviderStreamFn {
  return async function* () {
    for (const d of deltas) {
      yield { delta: d };
    }
    yield { done: true, usage };
  };
}

/** Async generator that throws after yielding the supplied deltas. */
function failingProvider(deltas: string[], err: Error): ProviderStreamFn {
  return async function* () {
    for (const d of deltas) {
      yield { delta: d };
    }
    throw err;
  };
}

/** Async generator that closes without ever emitting `done`. */
function noDoneProvider(deltas: string[]): ProviderStreamFn {
  return async function* () {
    for (const d of deltas) {
      yield { delta: d };
    }
  };
}

function abortableProvider(
  started: { resolve: () => void },
  captured: { signal?: AbortSignal } = {},
): ProviderStreamFn {
  return async function* ({ signal }) {
    captured.signal = signal;
    yield { delta: 'partial' };
    started.resolve();
    await new Promise<void>((_resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const onAbort = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  };
}

const baseHistory: StreamMessage[] = [
  { role: 'system', content: 'system goes here' },
  { role: 'user', content: 'hello' },
];

describe('runAgent', () => {
  let f: Fixture;

  beforeEach(async () => {
    f = await buildFixture();
  });

  afterEach(() => {
    f.ctx.close();
  });

  describe('happy path', () => {
    it('streams 3 deltas and persists message + run + events end-to-end', async () => {
      const provider = fakeProvider(['Hel', 'lo, ', 'world!'], {
        promptTokens: 10,
        completionTokens: 5,
      });

      let nowCounter = 1_000;
      const result = await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
          // Deterministic clock — start at 1000, end at 1042 → 42ms latency.
          now: () => {
            const v = nowCounter;
            nowCounter += 42;
            return v;
          },
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 'You are a CEO.',
          messages: baseHistory,
          provider,
          providerName: 'fake-provider',
          model: 'fake-model',
        },
      );

      // -- Result object --
      expect(result.messageId).toBeTypeOf('string');
      expect(result.runId).toBeTypeOf('string');
      expect(result.promptTokens).toBe(10);
      expect(result.completionTokens).toBe(5);
      // H11 (audit 2026-05-07): the fixture clock advances 42ms per `now()`
      // call. Pre-H11 the orchestrator made 2 clock calls (start + end);
      // post-H11 the batched-flusher makes additional calls per chunk for
      // the time-since-flush check. Latency is "still positive and a
      // multiple of 42ms" rather than the exact 42 the pre-H11 contract
      // could promise. The clock-call-count is implementation detail.
      expect(result.latencyMs).toBeGreaterThan(0);
      expect(result.latencyMs % 42).toBe(0);
      expect(result.costUsd).toBe('0.020000'); // 10*0.001 + 5*0.002

      // -- Message row --
      const msgs = f.messages.listByThread(f.threadId);
      expect(msgs).toHaveLength(1);
      const msg = msgs[0];
      expect(msg?.id).toBe(result.messageId);
      expect(msg?.authorId).toBe(f.employeeId);
      expect(msg?.authorKind).toBe('employee');
      expect(msg?.content).toBe('Hello, world!');

      // -- Run row --
      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows).toHaveLength(1);
      const run = runRows[0];
      expect(run?.id).toBe(result.runId);
      expect(run?.status).toBe('success');
      expect(run?.promptTokens).toBe(10);
      expect(run?.completionTokens).toBe(5);
      // H11: clock-call-count is implementation detail; assert truthful
      // properties (positive + multiple of the fixture's 42ms tick).
      expect(run?.latencyMs).toBeGreaterThan(0);
      expect((run?.latencyMs ?? 0) % 42).toBe(0);
      expect(run?.costUsd).toBe('0.020000');
      expect(run?.provider).toBe('fake-provider');
      expect(run?.model).toBe('fake-model');
      expect(run?.threadId).toBe(f.threadId);
      expect(run?.endedAt).not.toBeNull();
      expect(run?.error).toBeNull();

      // -- Cost calc was invoked exactly once with the right arguments --
      // C3 (audit 2026-05-07): the cost calculator now also receives
      // optional `cachedInputTokens` / `cacheWriteTokens` for
      // Anthropic prompt-caching attribution. The fake provider in
      // this fixture does not surface cache stats (legacy single-
      // turn happy path), so both default to 0.
      expect(f.costCalls).toEqual([
        {
          provider: 'fake-provider',
          model: 'fake-model',
          promptTokens: 10,
          completionTokens: 5,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
        },
      ]);

      // -- Event sequence (as subscribers saw it) --
      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual([
        'work.started',
        'token.delta',
        'token.delta',
        'token.delta',
        'work.completed',
      ]);

      // work.started payload
      const started = events[0] as DashboardEvent<WorkStartedPayload>;
      expect(started.actorKind).toBe('orchestrator');
      expect(started.actorId).toBe('orchestrator');
      expect(started.companyId).toBe(f.companyId);
      expect(started.payload).toEqual({
        threadId: f.threadId,
        employeeId: f.employeeId,
        provider: 'fake-provider',
        model: 'fake-model',
      });

      // token.delta payloads
      const deltaEvents = events.slice(1, 4) as DashboardEvent<TokenDeltaPayload>[];
      expect(deltaEvents.map((e) => e.payload.delta)).toEqual(['Hel', 'lo, ', 'world!']);
      expect(deltaEvents.map((e) => e.payload.offset)).toEqual([0, 3, 7]);
      for (const e of deltaEvents) {
        expect(e.payload.threadId).toBe(f.threadId);
        expect(e.payload.messageId).toBe(result.messageId);
        expect(e.actorKind).toBe('employee');
        expect(e.actorId).toBe(f.employeeId);
      }

      // work.completed payload — latency is a fixture-clock-call-count
      // artifact (H11 audit 2026-05-07); other fields are exact.
      const completed = events[4] as DashboardEvent<WorkCompletedPayload>;
      expect(completed.actorKind).toBe('orchestrator');
      expect(completed.payload.threadId).toBe(f.threadId);
      expect(completed.payload.messageId).toBe(result.messageId);
      expect(completed.payload.promptTokens).toBe(10);
      expect(completed.payload.completionTokens).toBe(5);
      expect(completed.payload.costUsd).toBe(0.02);
      expect(completed.payload.latencyMs).toBeGreaterThan(0);
      expect(completed.payload.latencyMs % 42).toBe(0);
    });

    it('persists final cumulative content with batched writes (H11 audit 2026-05-07)', async () => {
      // Pre-H11 this test asserted `['a', 'ab', 'abc']` — one DB write
      // per delta — which was exactly the per-chunk anti-pattern the
      // audit flagged at run-agent.ts:386: "Per-token DB writes —
      // messages.updateContent() fires on every delta. SQLite lock
      // churn at concurrency."
      //
      // Post-H11 the orchestrator batches DB writes by char-count
      // (BATCH_FLUSH_MIN_CHARS = 64) and time (BATCH_FLUSH_INTERVAL_MS
      // = 100ms), with a force-flush in the `finally` block on every
      // terminal path. The renderer still sees per-chunk deltas via
      // the `token.delta` event bus emit (verified by the sibling
      // "streams 3 deltas..." test); only DB writes are batched.
      //
      // This test now pins the new contract: fewer DB writes than
      // chunks, AND the final persisted content equals the cumulative
      // delta sum.
      const contentSnapshots: string[] = [];
      const wrappedMessages = {
        append: f.messages.append,
        updateContent: (id: string, content: string) => {
          contentSnapshots.push(content);
          f.messages.updateContent(id, content);
        },
      };

      const provider = fakeProvider(['a', 'b', 'c'], {
        promptTokens: 1,
        completionTokens: 3,
      });

      await runAgent(
        {
          bus: f.bus,
          messages: wrappedMessages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
        },
      );

      // H11 — DB writes are strictly fewer than the 3 incoming chunks
      // (the entire point of batching); each char is well under the
      // 64-char size threshold so any flushes that happen are
      // time-triggered or the final force-flush.
      expect(contentSnapshots.length).toBeLessThan(3);
      // Final persisted content equals the full cumulative stream —
      // proves the force-flush in `finally` lands the tail.
      expect(contentSnapshots[contentSnapshots.length - 1]).toBe('abc');
      // Final DB row reflects the same content (proves the wrapped
      // updateContent is on the live path, not just observed).
      expect(f.messages.listByThread(f.threadId)[0]?.content).toBe('abc');
    });

    it('names the employee when the work is done, with or without text', async () => {
      const usage: StreamUsage = { promptTokens: 1, completionTokens: 1 };
      const toolOnly: ProviderStreamFn = async function* () {
        yield { toolCall: { toolCallId: 't', toolName: 'note', args: {} } };
        yield { done: true, usage };
      };
      for (const provider of [fakeProvider(['hi'], usage), toolOnly]) {
        await runAgent(f, {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: [],
          provider,
          providerName: 'p',
          model: 'm',
        });
      }
      const completed = f.seen.filter((event) => event.type === 'work.completed');
      expect(completed.map((e) => (e.payload as WorkCompletedPayload).employeeId)).toEqual([
        f.employeeId,
        f.employeeId,
      ]);
    });

    it('emits work.started before any token.delta', async () => {
      const order: string[] = [];
      f.bus.subscribe((e) => order.push(e.type));

      await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider: fakeProvider(['x'], { promptTokens: 1, completionTokens: 1 }),
          providerName: 'p',
          model: 'm',
        },
      );

      expect(order[0]).toBe('work.started');
      expect(order[order.length - 1]).toBe('work.completed');
    });

    it('persists the assistant message row at start, before the first delta', async () => {
      // Pause the provider after start so we can inspect DB state mid-stream.
      let firstDeltaResolve: (() => void) | null = null;
      const firstDeltaSeen = new Promise<void>((res) => {
        firstDeltaResolve = res;
      });
      let proceedAfterCheck: () => void = () => {
        /* replaced synchronously by the Promise executor below */
      };
      const continueStream = new Promise<void>((res) => {
        proceedAfterCheck = res;
      });

      const provider: ProviderStreamFn = async function* () {
        yield { delta: 'x' };
        firstDeltaResolve?.();
        await continueStream;
        yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
      };

      const runP = runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
        },
      );

      // After the first delta but before `done`, the message row must
      // already exist (proves message.append() persists the row at
      // start, before any streaming). H11 (audit 2026-05-07): mid-
      // stream DB content lags the buffer by up to BATCH_FLUSH_MIN_CHARS
      // (64) or BATCH_FLUSH_INTERVAL_MS (100ms) — a single 'x' delta
      // doesn't trip either threshold, so the row is empty until the
      // force-flush in `finally` runs at stream-end. The renderer
      // still sees the 'x' via the `token.delta` event bus emit
      // (verified by the "streams 3 deltas..." sibling test).
      await firstDeltaSeen;
      const midRow = f.messages.listByThread(f.threadId);
      expect(midRow).toHaveLength(1);
      // The runs row also exists with status='running'.
      const midRuns = f.runs.listByEmployee(f.employeeId);
      expect(midRuns).toHaveLength(1);
      expect(midRuns[0]?.status).toBe('running');

      // Let the stream finish.
      proceedAfterCheck();
      await runP;

      // Post-stream the force-flush in `finally` writes the buffer.
      const finalRow = f.messages.listByThread(f.threadId);
      expect(finalRow[0]?.content).toBe('x');
      const finalRuns = f.runs.listByEmployee(f.employeeId);
      expect(finalRuns[0]?.status).toBe('success');
    });

    it('passes run and ticket context through to provider streams', async () => {
      const captured: {
        runId?: string | null;
        threadId?: string | null;
        companyId?: string | null;
        employeeId?: string | null;
        currentTicketId?: string | null;
      } = {};
      const provider: ProviderStreamFn = async function* (args) {
        captured.runId = args.runId;
        captured.threadId = args.threadId;
        captured.companyId = args.companyId;
        captured.employeeId = args.employeeId;
        captured.currentTicketId = args.currentTicketId;
        yield { delta: 'Ticket context received.' };
        yield { done: true, usage: { promptTokens: 3, completionTokens: 4 } };
      };

      const result = await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 'You are a CEO.',
          messages: baseHistory,
          provider,
          providerName: 'runtime:bash',
          model: 'profile-bash',
          currentTicketId: 'ticket-1',
        },
      );

      expect(captured).toEqual({
        runId: result.runId,
        threadId: f.threadId,
        companyId: f.companyId,
        employeeId: f.employeeId,
        currentTicketId: 'ticket-1',
      });
    });
  });

  describe('error handling', () => {
    it('a provider that throws closes the run with status=error and emits work.failed', async () => {
      const err = new Error('provider exploded');
      const provider = failingProvider(['partial'], err);

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        ),
      ).rejects.toThrow('provider exploded');

      // Run row exists, status='error', error string captured.
      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows).toHaveLength(1);
      expect(runRows[0]?.status).toBe('error');
      expect(runRows[0]?.error).toBe('provider exploded');
      expect(runRows[0]?.endedAt).not.toBeNull();

      // Bus emitted work.started + token.delta (for the partial chunk)
      // + work.failed — but NO work.completed.
      const events = f.seen;
      const types = events.map((e) => e.type);
      expect(types).toContain('work.started');
      expect(types).toContain('work.failed');
      expect(types).not.toContain('work.completed');

      // The provider answered before it failed, so the turn was billed.
      expect(f.runs.listByEmployee(f.employeeId)[0]?.costStatus).toBe('estimated');
    });

    it('a stream that ends without `done` is treated as a contract violation', async () => {
      const provider = noDoneProvider(['hi']);

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        ),
      ).rejects.toThrow(/usage record/);

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows[0]?.status).toBe('error');
      expect(runRows[0]?.error).toMatch(/usage record/);

      const types = f.seen.map((e) => e.type);
      expect(types).toContain('work.failed');
      expect(types).not.toContain('work.completed');
    });

    it('a stream that reports usage without assistant text is treated as provider failure', async () => {
      const provider = fakeProvider([], { promptTokens: 12, completionTokens: 49 });

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        ),
      ).rejects.toThrow(/without assistant text/);

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows[0]?.status).toBe('error');
      expect(runRows[0]?.promptTokens).toBe(12);
      expect(runRows[0]?.completionTokens).toBe(49);
      expect(runRows[0]?.error).toMatch(/without assistant text/);

      const messages = f.messages.listByThread(f.threadId);
      expect(messages[0]?.content).toMatch(/couldn't complete that reply/i);
      expect(messages[0]?.content).toMatch(/no assistant text/i);

      const events = f.seen;
      const types = events.map((e) => e.type);
      expect(types).toEqual(['work.started', 'work.failed']);
      expect(types).not.toContain('work.completed');

      const failed = events.at(-1);
      expect(failed?.payload).toMatchObject({
        threadId: f.threadId,
        messageId: messages[0]?.id,
        error: expect.stringMatching(/without assistant text/),
      });
      expect(runRows[0]).toMatchObject({ costUsd: '0.110000', costStatus: 'known' });
    });

    it('non-Error throws are coerced to a string in the error field', async () => {
      /* eslint-disable require-yield -- intentional: the generator throws before producing any chunk (same reason as the biome-ignore below) */
      // biome-ignore lint/correctness/useYield: intentional — generator throws before any chunk is produced (matches the runtime path where a provider rejects on first send)
      const provider: ProviderStreamFn = async function* () {
        throw 'string error';
      };
      /* eslint-enable require-yield */

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        ),
      ).rejects.toBe('string error');

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows[0]?.error).toBe('string error');
    });

    it('an aborted run is marked cancelled and emits work.failed without work.completed', async () => {
      let startedResolve: () => void = () => {
        /* replaced synchronously by the Promise executor below */
      };
      const started = new Promise<void>((resolve) => {
        startedResolve = resolve;
      });
      const captured: { signal?: AbortSignal } = {};
      const controller = new AbortController();
      const provider = abortableProvider({ resolve: startedResolve }, captured);

      const input = {
        companyId: f.companyId,
        threadId: f.threadId,
        employeeId: f.employeeId,
        system: 's',
        messages: baseHistory,
        provider,
        providerName: 'p',
        model: 'm',
        signal: controller.signal,
      } as Parameters<typeof runAgent>[1] & { signal: AbortSignal };

      const runP = runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        input,
      );

      await started;
      expect(captured.signal).toBeDefined();
      expect(captured.signal?.aborted).toBe(false);

      controller.abort();

      await expect(runP).rejects.toThrow(/aborted|canceled/i);

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows).toHaveLength(1);
      expect(runRows[0]?.status).toBe('cancelled');
      expect(runRows[0]?.error).toMatch(/canceled|aborted/i);

      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual(['work.started', 'token.delta', 'work.failed']);
      expect(events.map((e) => e.type)).not.toContain('work.completed');

      const messages = f.messages.listByThread(f.threadId);
      expect(messages[0]?.content).toBe('partial');
      expect(runRows[0]?.costStatus).toBe('estimated');
    });

    it('a stalled provider stream is aborted, closes the run, and preserves partial text with a retry note', async () => {
      let startedResolve: () => void = () => {
        /* replaced synchronously by the Promise executor below */
      };
      const started = new Promise<void>((resolve) => {
        startedResolve = resolve;
      });

      const provider = abortableProvider({ resolve: startedResolve });

      const runP = runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
          idleTimeoutMs: 25,
          timeoutMs: 1_000,
        },
      );

      await started;
      await expect(runP).rejects.toThrow(/stalled/i);

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows).toHaveLength(1);
      expect(runRows[0]?.status).toBe('error');
      expect(runRows[0]?.error).toMatch(/stalled/i);

      const messages = f.messages.listByThread(f.threadId);
      expect(messages[0]?.content).toContain('partial');
      expect(messages[0]?.content).toMatch(/provider stalled/i);
      expect(messages[0]?.content).toMatch(/please retry/i);

      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual(['work.started', 'token.delta', 'work.failed']);
      expect(events.map((e) => e.type)).not.toContain('work.completed');
      expect(runRows[0]?.costStatus).toBe('estimated');
    });

    it('does not classify quiet first-token latency as a stalled provider stream', async () => {
      const provider: ProviderStreamFn = async function* ({ signal }) {
        await new Promise<void>((resolve, reject) => {
          if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          function onAbort() {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            reject(new DOMException('Aborted', 'AbortError'));
          }
          const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          }, 40);
          signal?.addEventListener('abort', onAbort, { once: true });
        });
        yield { delta: 'cold start reply' };
        yield { done: true, usage: { promptTokens: 7, completionTokens: 3 } };
      };

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
            idleTimeoutMs: 25,
            timeoutMs: 500,
          },
        ),
      ).resolves.toMatchObject({
        promptTokens: 7,
        completionTokens: 3,
      });

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows[0]?.status).toBe('success');

      const messages = f.messages.listByThread(f.threadId);
      expect(messages[0]?.content).toBe('cold start reply');

      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual(['work.started', 'token.delta', 'work.completed']);
      expect(f.costCalls).toHaveLength(1);
    });

    it('closes a tool-only successful send_message turn with a synthesized reply', async () => {
      const provider: ProviderStreamFn = async function* () {
        yield {
          toolCall: {
            toolCallId: 'call-1',
            toolName: 'send_message_to_colleague',
            args: {
              recipientEmployeeId: 'emp-cmo',
              message: 'Please review the launch plan.',
            },
          },
        };
        yield {
          toolResult: {
            toolCallId: 'call-1',
            toolName: 'send_message_to_colleague',
            result: { success: true, recipientName: 'Mina Patel' },
          },
        };
        yield { done: true, usage: { promptTokens: 20, completionTokens: 4 } };
      };

      await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
        },
      );

      const messages = f.messages.listByThread(f.threadId);
      expect(messages[0]?.content).toBe('I sent the message to Mina Patel.');

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows[0]?.status).toBe('success');
      expect(runRows[0]?.toolCallsCount).toBe(1);

      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual(['work.started', 'tool.called', 'work.completed']);
      expect(f.costCalls).toHaveLength(1);
      expect(f.costCalls[0]).toMatchObject({ promptTokens: 20, completionTokens: 4 });
    });

    it('closes a tool-only turn with a generic message when tool results are not surfaced', async () => {
      // Simulates Vercel AI SDK behavior: tool calls are emitted but tool results
      // are handled internally and not surfaced through fullStream
      const provider: ProviderStreamFn = async function* () {
        yield {
          toolCall: {
            toolCallId: 'call-1',
            toolName: 'send_message_to_colleague',
            args: {
              recipientEmployeeId: 'emp-cmo',
              message: 'Please review the launch plan.',
            },
          },
        };
        // No tool-result chunk emitted — SDK handles it internally
        yield { done: true, usage: { promptTokens: 20, completionTokens: 4 } };
      };

      const result = await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 'You are Chase Manville.',
          messages: [{ role: 'user', content: 'Tell Mina about the launch plan.' }],
          provider,
          providerName: 'test-provider',
          model: 'test-model',
        },
      );

      expect(result.promptTokens).toBe(20);
      expect(result.completionTokens).toBe(4);

      const msgRows = f.messages.listByThread(f.threadId);
      expect(msgRows).toHaveLength(1);
      expect(msgRows[0]?.content).toBe("Done. I've taken care of that.");
      expect(msgRows[0]?.authorId).toBe(f.employeeId);

      const runRows = f.runs.listByEmployee(f.employeeId);
      expect(runRows[0]?.status).toBe('success');
      expect(runRows[0]?.toolCallsCount).toBe(1);

      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual(['work.started', 'tool.called', 'work.completed']);
    });
  });

  describe('what a turn costs and says when it does not end normally', () => {
    const recordRunSpend = vi.fn(async (_runId: string) => undefined);

    beforeEach(() => recordRunSpend.mockClear());

    function run(
      provider: ProviderStreamFn,
      extra: { signal?: AbortSignal; idleTimeoutMs?: number; timeoutMs?: number } = {},
    ) {
      return runAgent(
        { ...f, budgetGovernance: { recordRunSpend } },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 'x'.repeat(400),
          messages: [{ role: 'user', content: 'y'.repeat(400) }],
          provider,
          providerName: 'p',
          model: 'm',
          ...extra,
        },
      );
    }

    const lastRun = () => f.runs.listByEmployee(f.employeeId)[0];
    const lastText = () => f.messages.listByThread(f.threadId).at(-1)?.content;

    it('estimates a broken-off turn from its text and enters it in the budget', async () => {
      await expect(
        run(async function* () {
          yield { delta: 'z'.repeat(40) };
          throw new Error('server fell over');
        }),
      ).rejects.toThrow('server fell over');
      expect(f.seen.at(-1)?.type).toBe('work.failed');
      expect(f.seen.at(-1)?.payload).not.toHaveProperty('stopped');

      expect(lastRun()).toMatchObject({
        status: 'error',
        promptTokens: 200,
        completionTokens: 10,
        costStatus: 'estimated',
      });
      expect(recordRunSpend).toHaveBeenCalledExactlyOnceWith(lastRun()?.id);
    });

    it('charges nothing when the provider never answered', async () => {
      await expect(
        run(async function* () {
          yield* [];
          throw new Error('wrong key');
        }),
      ).rejects.toThrow('wrong key');
      expect(lastRun()).toMatchObject({ promptTokens: 0, costUsd: '0', costStatus: 'known' });
    });

    it('estimates the question of a turn that was stopped before its answer', async () => {
      const stop = new AbortController();
      await expect(
        run(
          async function* ({ signal }) {
            yield* [];
            stop.abort();
            signal?.throwIfAborted();
          },
          { signal: stop.signal },
        ),
      ).rejects.toThrow();
      expect(lastRun()).toMatchObject({
        status: 'cancelled',
        promptTokens: 200,
        completionTokens: 0,
        costStatus: 'estimated',
      });
    });

    it('charges nothing for a turn that was stopped before its question went out', async () => {
      await expect(
        run(
          async function* ({ signal }) {
            yield* [];
            signal?.throwIfAborted();
          },
          { signal: AbortSignal.abort() },
        ),
      ).rejects.toThrow();
      expect(lastRun()).toMatchObject({ promptTokens: 0, costUsd: '0', costStatus: 'known' });
    });

    it('charges nothing for a try that was stopped before it was made', async () => {
      const stop = new AbortController();
      let calls = 0;
      await expect(
        run(
          async function* () {
            yield* [];
            calls += 1;
            setTimeout(() => stop.abort(), 5);
            throw Object.assign(new Error('HTTP 429'), { retryAfter: 30 });
          },
          { signal: stop.signal },
        ),
      ).rejects.toThrow();
      expect(calls).toBe(1);
      expect(lastRun()).toMatchObject({
        status: 'cancelled',
        error: 'Run canceled by user',
        promptTokens: 0,
        costUsd: '0',
        costStatus: 'known',
      });
    }, 2_000);

    it('keeps what a stopped turn had been charged for its tool rounds', async () => {
      const stop = new AbortController();
      const call = { toolCallId: 'c', toolName: 'read_file' };
      await expect(
        run(
          async function* ({ signal }) {
            for (const promptTokens of [1000, 2000]) {
              yield { toolCall: { ...call, args: {} } };
              yield { toolResult: { ...call, result: 'contents' } };
              yield { request: { promptTokens, completionTokens: 50 } };
            }
            yield { delta: 'z'.repeat(40) };
            stop.abort();
            signal?.throwIfAborted();
          },
          { signal: stop.signal },
        ),
      ).rejects.toThrow();
      const { promptTokens = 0, completionTokens = 0, costStatus } = lastRun() ?? {};
      expect(promptTokens).toBeGreaterThan(3200);
      expect(completionTokens).toBe(110);
      expect(costStatus).toBe('estimated');
    });

    it('does not take a model that thinks for a long time for a stalled one', async () => {
      await run(
        async function* () {
          yield { delta: 'Let me check. ' };
          for (let step = 0; step < 6; step++) {
            await new Promise((resolve) => setTimeout(resolve, 10));
            yield { thinking: 'Hm. ' };
          }
          yield { delta: 'Done.' };
          yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
        },
        { idleTimeoutMs: 40 },
      );
      expect(lastRun()?.status).toBe('success');
      expect(lastText()).toBe('Let me check. Done.');
    });

    describe('while a tool is at work', () => {
      const silence = (signal?: AbortSignal) =>
        new Promise<never>((_resolve, reject) => {
          const abort = () => reject(new DOMException('Aborted', 'AbortError'));
          if (signal?.aborted) abort();
          signal?.addEventListener('abort', abort, { once: true });
        });
      /** A tool that takes a while, and ends at once when its turn does. */
      const working = (signal?: AbortSignal) =>
        Promise.race([new Promise((resolve) => setTimeout(resolve, 90)), silence(signal)]);
      const call = (toolCallId: string, toolName = 'shell') => ({
        toolCall: { toolCallId, toolName, args: {} },
      });
      const result = (toolCallId: string, toolName = 'shell') => ({
        toolResult: { toolCallId, toolName, result: { success: true } },
      });
      const usage = { promptTokens: 1, completionTokens: 1 };
      /** These events, and then nothing more. */
      const thenSilent = (...events: ProviderStreamEvent[]): ProviderStreamFn =>
        async function* ({ signal }) {
          yield* events;
          await silence(signal);
        };

      it('does not take the provider for a stalled one', async () => {
        await run(
          async function* ({ signal }) {
            yield call('a');
            await working(signal);
            yield result('a');
            yield { delta: 'The build passed.' };
            yield { done: true, usage };
          },
          { idleTimeoutMs: 30 },
        );
        expect(lastRun()?.status).toBe('success');
        expect(lastText()).toBe('The build passed.');
      });

      it('waits for the slower of two, also when both have one id', async () => {
        await run(
          async function* ({ signal }) {
            yield call('a');
            yield call('a', 'git');
            yield result('a');
            await working(signal);
            yield result('a', 'git');
            yield { delta: 'Both are done.' };
            yield { done: true, usage };
          },
          { idleTimeoutMs: 30 },
        );
        expect(lastText()).toBe('Both are done.');
      });

      it.each<[string, ProviderStreamEvent[]]>([
        ['once the tool is done', [call('a'), result('a')]],
        ['once two with one id are done', [call('a'), call('a'), result('a'), result('a')]],
        ['once the request is over, also without a result', [call('a'), { request: usage }]],
        ['after a result of a tool nobody called', [result('b')]],
      ])('counts the silence of the provider again %s', async (_when, events) => {
        await expect(
          run(thenSilent(...events), { idleTimeoutMs: 30, timeoutMs: 5_000 }),
        ).rejects.toThrow('provider stream stalled before completing reply');
        expect(lastText()).toBe("I couldn't complete that reply because the provider stalled.");
      });

      it('ends the turn at once when the connection breaks', async () => {
        await expect(
          run(async function* () {
            yield call('a');
            throw new Error('the connection broke');
          }),
        ).rejects.toThrow('the connection broke');
        expect(lastRun()).toMatchObject({ status: 'error', error: 'the connection broke' });
      });

      it('still ends a turn that reaches the limit for all of it, and says what is true', async () => {
        const said =
          'The turn took longer than two minutes, and the tool "create document" was still running.';
        await expect(
          run(thenSilent({ delta: 'I write it down.' }, call('a', 'create_document')), {
            idleTimeoutMs: 20,
            timeoutMs: 80,
          }),
        ).rejects.toThrow(said);
        expect(lastRun()).toMatchObject({ status: 'error', error: said });
        expect(lastText()).toBe(
          'I write it down.\n\nI couldn\'t finish that reply. The turn took longer than two minutes, and the tool "create document" was still running.',
        );
        expect(f.seen.at(-1)).toMatchObject({ type: 'work.failed', payload: { error: said } });
      });

      it('names each tool that was still running once', async () => {
        await expect(
          run(
            thenSilent(call('a'), call('b', 'git'), call('c'), call('d', 'browse'), result('d')),
            {
              timeoutMs: 60,
            },
          ),
        ).rejects.toThrow(
          'The turn took longer than two minutes, and these tools were still running: "shell", "git".',
        );
      });

      it('blames the provider for that limit when no tool was running', async () => {
        await expect(
          run(thenSilent(call('a'), result('a')), { idleTimeoutMs: 5_000, timeoutMs: 60 }),
        ).rejects.toThrow('provider timed out before completing reply');
        expect(lastText()).toBe("I couldn't complete that reply because the provider timed out.");
      });
    });

    it('takes the price the provider names, even a price of 0', async () => {
      const request = { promptTokens: 5, completionTokens: 5 };
      const usage = {
        promptTokens: 10,
        completionTokens: 10,
        requests: [request, request],
        costUsd: 0,
      };
      await run(fakeProvider(['ok'], usage));
      expect(f.costCalls.at(-1)).toMatchObject(usage);
      expect(lastRun()?.costStatus).toBe('known');
    });

    it('stores a reply that reached its length limit, and says so', async () => {
      await run(async function* () {
        yield { delta: 'First half' };
        yield { done: true, cutShort: true, usage: { promptTokens: 1, completionTokens: 1 } };
      });
      expect(lastRun()?.status).toBe('success');
      expect(lastText()).toBe(
        "First half\n\nI couldn't finish that reply because it reached its length limit. Ask me to continue.",
      );
    });

    it('says what failed instead of claiming the work is done', async () => {
      await run(async function* () {
        yield { toolCall: { toolCallId: 't', toolName: 'create_ticket', args: {} } };
        yield {
          toolResult: {
            toolCallId: 't',
            toolName: 'create_ticket',
            result: { success: false, error: 'The title is missing.' },
          },
        };
        yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
      });
      expect(lastText()).toBe(
        'I couldn\'t finish this. The tool "create ticket" failed: The title is missing.',
      );
    });

    it('says that the app closed, and keeps the text so far', async () => {
      const controller = new AbortController();
      const turn = run(
        async function* ({ signal }) {
          yield { delta: 'Half' };
          controller.abort(new AppClosingError());
          signal?.throwIfAborted();
        },
        { signal: controller.signal },
      );
      await expect(turn).rejects.toThrow(AppClosingError);
      expect(lastRun()?.status).toBe('cancelled');
      expect(f.seen.at(-1)).toMatchObject({ type: 'work.failed', payload: { stopped: true } });
      expect(lastText()).toBe(
        'Half\n\nThe app closed before I finished this reply. Please ask again.',
      );
    });

    it('says that the program of a stopped runtime may still be running', async () => {
      const controller = new AbortController();
      const reason = new DOMException('This operation was aborted', 'AbortError');
      const turn = run(
        async function* () {
          yield* [];
          controller.abort(reason);
          throw new MayStillRunError('The runtime', reason);
        },
        { signal: controller.signal },
      );
      // Whoever asked for the turn still learns that it was stopped, and nothing else.
      await expect(turn).rejects.toBe(reason);
      expect(lastRun()).toMatchObject({
        status: 'cancelled',
        error:
          'Run canceled by user. The runtime was told to end, but it or something it started may still be running.',
      });
    });

    it('stops while it waits to try again', async () => {
      const controller = new AbortController();
      const turn = run(
        async function* () {
          yield* [];
          setTimeout(() => controller.abort(), 5);
          throw Object.assign(new Error('HTTP 429'), { retryAfter: 30 });
        },
        { signal: controller.signal },
      );
      await expect(turn).rejects.toThrow();
      expect(lastRun()).toMatchObject({ status: 'cancelled', error: 'Run canceled by user' });
      expect(f.seen.at(-1)).toMatchObject({
        type: 'work.failed',
        payload: { stopped: true, runId: lastRun()?.id },
      });
      expect(lastRun()?.id).toEqual(expect.any(String));
    }, 2_000);

    it('tries again when the provider hangs up before it answers', async () => {
      let attempts = 0;
      await run(async function* () {
        attempts++;
        if (attempts === 1) throw new Error('The connection closed before the reply was complete.');
        yield { delta: 'ok' };
        yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
      });
      expect(attempts).toBe(2);
    });
  });

  describe('transient-failure retry', () => {
    /**
     * Build a provider that throws on its first N invocations and then
     * starts succeeding on invocation N+1. Each call returns a fresh
     * generator, mirroring how `makeOllamaStream` etc. behave when the
     * orchestrator drives them across attempts. The returned `getCalls`
     * accessor lets tests assert how many times the provider was
     * actually invoked — which IS the retry-loop's behaviour under test.
     */
    function buildFlakyProvider(args: {
      failuresBeforeSuccess: number;
      failureError: Error;
      successDeltas: string[];
      successUsage: StreamUsage;
    }): { provider: ProviderStreamFn; getCalls: () => number } {
      let calls = 0;
      const provider: ProviderStreamFn = async function* () {
        calls += 1;
        if (calls <= args.failuresBeforeSuccess) {
          throw args.failureError;
        }
        for (const delta of args.successDeltas) {
          yield { delta };
        }
        yield { done: true, usage: args.successUsage };
      };
      return { provider, getCalls: () => calls };
    }

    /** Provider that yields one chunk, then throws on the same generator. */
    function buildPostChunkFailureProvider(err: Error): {
      provider: ProviderStreamFn;
      getCalls: () => number;
    } {
      let calls = 0;
      const provider: ProviderStreamFn = async function* () {
        calls += 1;
        yield { delta: 'partial' };
        throw err;
      };
      return { provider, getCalls: () => calls };
    }

    /**
     * H5 audit 2026-05-07 — 429 path. Build a 429 error whose
     * `Retry-After` header is 0 seconds so the test does not have to
     * wait the default 1s exponential backoff. Behavioral parity with
     * the network-flake retry test above; the only difference is the
     * error shape and the implicit backoff policy chosen by
     * `getProviderRetryBackoffMs`.
     */
    function buildHttp429Error(): Error {
      return Object.assign(new Error('HTTP 429 Too Many Requests'), {
        status: 429,
        // 0-second wait → tests resolve quickly; verifies the
        // Retry-After parsing path is wired into the backoff helper.
        headers: { 'retry-after': '0' },
      });
    }

    it('retries on HTTP 429 (audit H5) with Retry-After=0 and recovers', async () => {
      const { provider, getCalls } = buildFlakyProvider({
        failuresBeforeSuccess: 1,
        failureError: buildHttp429Error(),
        successDeltas: ['ok'],
        successUsage: { promptTokens: 1, completionTokens: 1 },
      });

      const result = await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'rate-limited-provider',
          model: 'rate-limited-model',
        },
      );

      expect(getCalls()).toBe(2); // 1 × 429 + 1 success
      expect(result.completionTokens).toBe(1);
      const runs = f.runs.listByEmployee(f.employeeId);
      expect(runs[0]?.status).toBe('success');
      expect(runs[0]?.error).toBeNull();
    });

    it('retries on HTTP 429 (audit H5) up to MAX_PROVIDER_ATTEMPTS before giving up', async () => {
      const { provider, getCalls } = buildFlakyProvider({
        failuresBeforeSuccess: Number.POSITIVE_INFINITY, // every attempt 429s
        failureError: buildHttp429Error(),
        successDeltas: [],
        successUsage: { promptTokens: 0, completionTokens: 0 },
      });

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'rate-limited-provider',
            model: 'rate-limited-model',
          },
        ),
      ).rejects.toThrow();

      // 1 initial + 2 retries = 3 invocations under MAX_PROVIDER_ATTEMPTS=3.
      expect(getCalls()).toBe(3);

      const runs = f.runs.listByEmployee(f.employeeId);
      expect(runs[0]?.status).toBe('error');
    });

    it('retries once on a transient pre-stream "fetch failed" and recovers', async () => {
      const { provider, getCalls } = buildFlakyProvider({
        failuresBeforeSuccess: 1,
        failureError: new TypeError('fetch failed'),
        successDeltas: ['Hello', ', world!'],
        successUsage: { promptTokens: 6, completionTokens: 7 },
      });

      const result = await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'flaky-provider',
          model: 'flaky-model',
        },
      );

      expect(getCalls()).toBe(2); // 1 failure + 1 success
      expect(result.promptTokens).toBe(6);
      expect(result.completionTokens).toBe(7);

      // Exactly one message row, exactly one runs row — no duplication
      // from the retried attempt.
      const msgs = f.messages.listByThread(f.threadId);
      expect(msgs).toHaveLength(1);
      expect(msgs[0]?.content).toBe('Hello, world!');

      const runs = f.runs.listByEmployee(f.employeeId);
      expect(runs).toHaveLength(1);
      expect(runs[0]?.status).toBe('success');
      expect(runs[0]?.error).toBeNull();

      // No work.failed emitted — the user-visible event sequence looks
      // identical to a clean first-attempt success.
      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual([
        'work.started',
        'token.delta',
        'token.delta',
        'work.completed',
      ]);
    });

    it('exhausts retries and surfaces a friendly "connection dropped" error', async () => {
      const { provider, getCalls } = buildFlakyProvider({
        failuresBeforeSuccess: Number.POSITIVE_INFINITY, // every attempt fails
        failureError: new TypeError('fetch failed'),
        successDeltas: [],
        successUsage: { promptTokens: 0, completionTokens: 0 },
      });

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'flaky-provider',
            model: 'flaky-model',
          },
        ),
      ).rejects.toThrow(/provider connection dropped/i);

      // H5 (audit 2026-05-07): MAX_PROVIDER_ATTEMPTS bumped from 2 → 3 so
      // HTTP 429 cascades have two retries' worth of exponential backoff.
      // Network-layer flakes inherit the same loop boundary — at 200ms
      // each, the extra retry adds at most 200ms on the rare double-flake.
      // 1 initial + 2 retries = 3 invocations, then we give up.
      expect(getCalls()).toBe(3);

      const runs = f.runs.listByEmployee(f.employeeId);
      expect(runs).toHaveLength(1);
      expect(runs[0]?.status).toBe('error');
      expect(runs[0]?.error).toMatch(/provider connection dropped/i);

      // The renderer-visible event for the retry-exhausted case is the
      // same single `work.failed` it would have seen in any other
      // failure mode — only the message text changes.
      const events = f.seen;
      expect(events.map((e) => e.type)).toEqual(['work.started', 'work.failed']);
    });

    it('does NOT retry once any chunk has streamed', async () => {
      const { provider, getCalls } = buildPostChunkFailureProvider(new TypeError('fetch failed'));

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        ),
      ).rejects.toThrow('fetch failed');

      // Only one invocation — the post-chunk path is not retry-eligible
      // because retrying would duplicate the already-streamed content
      // into the open message bubble.
      expect(getCalls()).toBe(1);

      const runs = f.runs.listByEmployee(f.employeeId);
      expect(runs[0]?.status).toBe('error');
      // The raw error survives — no "connection dropped" rewrite when
      // chunks already streamed (we trust the renderer to handle the
      // partial reply explicitly).
      expect(runs[0]?.error).toBe('fetch failed');
    });

    it('does NOT retry non-transient errors', async () => {
      const { provider, getCalls } = buildFlakyProvider({
        failuresBeforeSuccess: 1,
        failureError: new Error('[provider-router/ollama] Ollama returned HTTP 400: bad input'),
        successDeltas: ['unused'],
        successUsage: { promptTokens: 1, completionTokens: 1 },
      });

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        ),
      ).rejects.toThrow(/HTTP 400/);

      // Single invocation — HTTP-status errors are explicit provider
      // responses, not transport flakes.
      expect(getCalls()).toBe(1);
    });

    it('does NOT retry when the user abort signal is already aborted', async () => {
      const { provider, getCalls } = buildFlakyProvider({
        failuresBeforeSuccess: 1,
        failureError: new TypeError('fetch failed'),
        successDeltas: ['unused'],
        successUsage: { promptTokens: 1, completionTokens: 1 },
      });

      const ac = new AbortController();
      ac.abort(); // pre-aborted

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
            signal: ac.signal,
          },
        ),
      ).rejects.toThrow();

      // Only the initial invocation — the retry path checks the signal
      // and the captured abortKind before sleeping.
      expect(getCalls()).toBe(1);

      const runs = f.runs.listByEmployee(f.employeeId);
      expect(runs[0]?.status).toBe('cancelled');
    });

    it('preserves the original error as `cause` when retries exhaust', async () => {
      const rootError = new TypeError('fetch failed');
      const { provider } = buildFlakyProvider({
        failuresBeforeSuccess: Number.POSITIVE_INFINITY,
        failureError: rootError,
        successDeltas: [],
        successUsage: { promptTokens: 0, completionTokens: 0 },
      });

      let thrown: unknown = null;
      try {
        await runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        );
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(Error);
      expect((thrown as Error).message).toMatch(/provider connection dropped/i);
      // Original error survives on `.cause` for forensic logging.
      expect((thrown as Error & { cause?: unknown }).cause).toBe(rootError);
    });
  });

  // ---------------------------------------------------------------------
  // H4 audit 2026-05-07 — traceId propagation
  // ---------------------------------------------------------------------

  describe('H4 — traceId propagation (audit 2026-05-07)', () => {
    it('mints a 32-hex traceId, threads it onto runs.start, RunAgentResult, and every emitted event', async () => {
      const provider = fakeProvider(['hi', '!'], { promptTokens: 1, completionTokens: 1 });
      const result = await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 'You are a CEO.',
          messages: baseHistory,
          provider,
          providerName: 'fake',
          model: 'fake-model',
        },
      );

      // Result carries a valid trace ID.
      expect(result.traceId).toMatch(/^[0-9a-f]{32}$/);

      // The runs row carries the same trace ID.
      const runRow = f.runs.listByEmployee(f.employeeId)[0];
      expect(runRow?.traceId).toBe(result.traceId);

      // Every event emitted during the run shares the trace ID — the
      // audit's "reconstruct end-to-end run from logs" requirement.
      const events = f.seen;
      expect(events.length).toBeGreaterThan(0);
      for (const e of events) {
        expect(e.traceId).toBe(result.traceId);
      }
    });

    it('two independent runAgent calls produce two distinct traceIds (no leakage)', async () => {
      const p1 = fakeProvider(['a'], { promptTokens: 1, completionTokens: 1 });
      const p2 = fakeProvider(['b'], { promptTokens: 1, completionTokens: 1 });

      const r1 = await runAgent(
        { bus: f.bus, messages: f.messages, runs: f.runs, calcCost: f.calcCost },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider: p1,
          providerName: 'p',
          model: 'm',
        },
      );
      const r2 = await runAgent(
        { bus: f.bus, messages: f.messages, runs: f.runs, calcCost: f.calcCost },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider: p2,
          providerName: 'p',
          model: 'm',
        },
      );

      expect(r1.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(r2.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(r1.traceId).not.toBe(r2.traceId);
    });
  });

  // ---------------------------------------------------------------------
  // H11 — batched streaming-delta DB writes (audit 2026-05-07).
  //
  // Audit complaint: "Per-token DB writes — messages.updateContent()
  // fires on every delta. SQLite lock churn at concurrency."
  //
  // Resolution: hybrid OR-batched flusher with BATCH_FLUSH_MIN_CHARS = 64
  // (size trigger) and BATCH_FLUSH_INTERVAL_MS = 100 (time trigger). The
  // renderer keeps its smoothness via per-chunk `token.delta` events;
  // only DB writes are throttled. The `finally` block at each retry
  // attempt's exit force-flushes the pending tail so every terminal
  // path (success, error, cancel, timeout) lands the final state.
  // ---------------------------------------------------------------------
  describe('H11 audit (2026-05-07): batched streaming-delta DB writes', () => {
    function spyMessages(target: Fixture['messages']) {
      const writes: Array<{ id: string; content: string }> = [];
      return {
        repo: {
          append: target.append,
          updateContent: (id: string, content: string) => {
            writes.push({ id, content });
            target.updateContent(id, content);
          },
        },
        writes,
      };
    }

    it('many tiny chunks below the 64-char threshold land in 1 DB write at force-flush', async () => {
      // 50 single-char deltas, each well under the size threshold.
      // The fixture clock advances 42ms per `now()` call. For each
      // delta the orchestrator calls `now()` once for the time check,
      // so by ~delta 3 (sinceFlush ≈ 126ms) the time-trigger fires
      // its first flush. Subsequent deltas re-trigger time flushes
      // after every ~3 chunks. Even so, the total write count is
      // strictly less than the 50 chunks — proving batching is
      // engaged. Pre-H11 this would have been exactly 50 writes.
      const deltas = Array.from({ length: 50 }, () => 'x');
      const provider = fakeProvider(deltas, { promptTokens: 1, completionTokens: 50 });
      const { repo, writes } = spyMessages(f.messages);

      await runAgent(
        {
          bus: f.bus,
          messages: repo,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
        },
      );

      // Strictly fewer DB writes than chunks (the audit's complaint).
      expect(writes.length).toBeLessThan(deltas.length);
      // Final write contains the cumulative stream.
      expect(writes[writes.length - 1]?.content).toBe('x'.repeat(50));
      // Final DB row reflects the same.
      expect(f.messages.listByThread(f.threadId)[0]?.content).toBe('x'.repeat(50));
    });

    it('a single delta over BATCH_FLUSH_MIN_CHARS (64) triggers a size-based flush', async () => {
      // One 200-char delta exceeds the size threshold; flush fires
      // mid-stream (size-triggered) and the final force-flush in
      // `finally` is a no-op because lastFlushedLength already equals
      // buffer.length. So we expect exactly 1 DB write.
      const big = 'a'.repeat(200);
      const provider = fakeProvider([big], { promptTokens: 1, completionTokens: 50 });
      const { repo, writes } = spyMessages(f.messages);

      await runAgent(
        {
          bus: f.bus,
          messages: repo,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
        },
      );

      // Exactly one write — the size threshold fired immediately on
      // the only delta, and the force-flush had no pending content.
      expect(writes).toHaveLength(1);
      expect(writes[0]?.content).toBe(big);
    });

    it('renderer still sees per-chunk deltas via token.delta event bus (batching does NOT throttle events)', async () => {
      // The audit's directive was "batch DB writes" — NOT "batch
      // events". The renderer's typing animation depends on the
      // event bus emitting every delta. This test pins the contract:
      // 10 chunks → 10 token.delta events, regardless of how many
      // DB writes happened.
      const deltas = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
      const provider = fakeProvider(deltas, { promptTokens: 1, completionTokens: 10 });

      await runAgent(
        {
          bus: f.bus,
          messages: f.messages,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
        },
      );

      const events = f.seen;
      const tokenDeltas = events.filter((e) => e.type === 'token.delta');
      // One event per chunk — batching is DB-only.
      expect(tokenDeltas).toHaveLength(deltas.length);
      // Concatenated deltas equal the cumulative stream.
      const concat = tokenDeltas.map((e) => (e.payload as TokenDeltaPayload).delta).join('');
      expect(concat).toBe('abcdefghij');
    });

    it('error mid-stream lands the pre-error buffer in the DB (force-flush in `finally`)', async () => {
      // A provider that yields some chunks then throws. Pre-H11 the
      // per-chunk writes had already persisted everything; post-H11
      // the buffer might still hold un-flushed content at throw time.
      // The `finally` block's force-flush guarantees the pre-error
      // content lands so the renderer's optimistic state is honored
      // even when the run fails.
      const provider = failingProvider(['hello'], new Error('boom'));
      const { repo, writes } = spyMessages(f.messages);

      await expect(
        runAgent(
          {
            bus: f.bus,
            messages: repo,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        ),
      ).rejects.toThrow('boom');

      // The 'hello' chunk arrived before the throw; the force-flush
      // in `finally` persisted it before the error finalize ran.
      expect(writes.length).toBeGreaterThan(0);
      expect(writes[writes.length - 1]?.content).toBe('hello');
      expect(f.messages.listByThread(f.threadId)[0]?.content).toBe('hello');
    });

    it('cancel mid-stream lands the pre-cancel buffer in the DB', async () => {
      // External abort signal fires after the first delta. The
      // `finally` block's force-flush guarantees the pre-cancel
      // content lands so the renderer's optimistic state survives.
      const started = {
        resolve: () => {
          /* replaced synchronously by the Promise executor below */
        },
      };
      const startedP = new Promise<void>((res) => {
        started.resolve = res;
      });
      const controller = new AbortController();
      const provider = abortableProvider(started);
      const { repo, writes } = spyMessages(f.messages);

      const runP = runAgent(
        {
          bus: f.bus,
          messages: repo,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
          signal: controller.signal,
        },
      );

      await startedP;
      controller.abort();
      await expect(runP).rejects.toThrow();

      // The 'partial' chunk that arrived before the abort was force-
      // flushed by the `finally` block.
      expect(writes.length).toBeGreaterThan(0);
      expect(writes[writes.length - 1]?.content).toBe('partial');
      expect(f.messages.listByThread(f.threadId)[0]?.content).toBe('partial');
    });

    it('zero-delta stream (only `done` chunk, no text) writes nothing — flusher is no-op when buffer is empty', async () => {
      // The buffer never grew; nothing pending. Both the per-chunk
      // attempts and the final force-flush short-circuit on
      // `pending <= 0` so updateContent is never called.
      const provider: ProviderStreamFn = async function* () {
        yield { done: true, usage: { promptTokens: 1, completionTokens: 0 } };
      };
      const { repo, writes } = spyMessages(f.messages);

      // The "no text" path falls through to the empty-buffer branch
      // which writes a generic message OR throws. We don't care about
      // that downstream behavior — we care that the flusher itself
      // didn't write the empty buffer.
      await runAgent(
        {
          bus: f.bus,
          messages: repo,
          runs: f.runs,
          calcCost: f.calcCost,
        },
        {
          companyId: f.companyId,
          threadId: f.threadId,
          employeeId: f.employeeId,
          system: 's',
          messages: baseHistory,
          provider,
          providerName: 'p',
          model: 'm',
        },
      ).catch(() => {
        // Tolerate the "no assistant text" error; this test is about
        // the flusher's idempotence on an empty buffer.
      });

      // None of the writes have empty content from the flusher (any
      // writes that DID happen were post-stream overwrites — e.g., a
      // generic-acknowledgment write or an error-message write —
      // never empty).
      expect(writes.every((w) => w.content !== '')).toBe(true);
    });
  });

  // ---------------------------------------------------------------------
  // H15 audit (2026-05-07): default chat path tool-result size cap.
  //
  // Mirrors `safeStringify`'s 8000-char cap (packages/intelligence/src/loop/loop.ts:506)
  // so the same trust-boundary protection applies whether a tool result
  // reaches the user via the agentic loop OR the default chat path.
  // `synthesizeToolOnlyReply` is the projection site: anything it returns
  // is written verbatim to `messages.content` and shown to the user.
  // ---------------------------------------------------------------------
  describe('H15 audit (2026-05-07): default-chat tool-result size cap', () => {
    // -- Pure helper coverage --------------------------------------------
    describe('capToolResultString', () => {
      it('returns the input verbatim when length <= MAX', () => {
        const under = 'hello world';
        const cap = capToolResultString(under);
        expect(cap.text).toBe(under);
        expect(cap.truncated).toBe(false);
      });

      it('passes through an exact-cap-length string untouched', () => {
        const exact = 'x'.repeat(MAX_TOOL_RESULT_REPLY_CHARS);
        const cap = capToolResultString(exact);
        expect(cap.text).toBe(exact);
        expect(cap.text.length).toBe(MAX_TOOL_RESULT_REPLY_CHARS);
        expect(cap.truncated).toBe(false);
      });

      it('truncates over-cap input to MAX content chars + marker (matches safeStringify contract)', () => {
        const over = 'a'.repeat(MAX_TOOL_RESULT_REPLY_CHARS + 1000);
        const cap = capToolResultString(over);
        expect(cap.truncated).toBe(true);
        // Output = MAX chars of original content + the truncation
        // marker (a tag, not part of the budget). Mirrors the loop's
        // `safeStringify` in packages/intelligence/src/loop/loop.ts.
        expect(cap.text.length).toBe(
          MAX_TOOL_RESULT_REPLY_CHARS + TOOL_RESULT_TRUNCATION_MARKER.length,
        );
        expect(cap.text.endsWith(TOOL_RESULT_TRUNCATION_MARKER)).toBe(true);
        // The first MAX chars are the original content unmodified.
        expect(cap.text.slice(0, MAX_TOOL_RESULT_REPLY_CHARS)).toBe(
          'a'.repeat(MAX_TOOL_RESULT_REPLY_CHARS),
        );
      });

      it('respects an explicit lower max argument', () => {
        const cap = capToolResultString('abcdefghijklmnop', 10);
        expect(cap.truncated).toBe(true);
        // 10 content chars + marker.
        expect(cap.text.length).toBe(10 + TOOL_RESULT_TRUNCATION_MARKER.length);
        expect(cap.text.startsWith('abcdefghij')).toBe(true);
        expect(cap.text.endsWith(TOOL_RESULT_TRUNCATION_MARKER)).toBe(true);
      });

      it('is a no-op on an empty string', () => {
        const cap = capToolResultString('');
        expect(cap.text).toBe('');
        expect(cap.truncated).toBe(false);
      });
    });

    // -- Service-level integration (the audit's named regression) --------
    it('caps an oversized tool-result message before it lands in messages.content', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* swallow console output in test */
      });
      try {
        // 12_000 chars — well past the 8000 cap. Pre-H15 this would
        // have been written verbatim to the SQLite messages row and
        // shown to the user. Audit 2026-05-07 H15.
        const oversize = 'A'.repeat(12_000);
        const provider: ProviderStreamFn = async function* () {
          yield {
            toolCall: {
              toolCallId: 'call-1',
              toolName: 'query_tickets',
              args: { status: 'open' },
            },
          };
          yield {
            toolResult: {
              toolCallId: 'call-1',
              toolName: 'query_tickets',
              result: { success: true, message: oversize },
            },
          };
          yield { done: true, usage: { promptTokens: 20, completionTokens: 0 } };
        };

        await runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        );

        const messages = f.messages.listByThread(f.threadId);
        const content = messages[0]?.content ?? '';
        // Persisted content = MAX content chars + the truncation marker.
        // Mirrors the loop's `safeStringify` shape so the same idiom
        // renders identically across both paths.
        expect(content.length).toBe(
          MAX_TOOL_RESULT_REPLY_CHARS + TOOL_RESULT_TRUNCATION_MARKER.length,
        );
        expect(content.endsWith(TOOL_RESULT_TRUNCATION_MARKER)).toBe(true);
        // Truncation surfaced via console.warn for diagnosability.
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('H15: tool-result message from "query_tickets"'),
        );
      } finally {
        warn.mockRestore();
      }
    });

    it('caps an oversized recipientName on send_message_to_colleague before templating', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* swallow console output in test */
      });
      try {
        // 12_000-char "recipientName" — a misbehaving tool implementation
        // could return this. Without the cap, the templated reply
        // would balloon to "I sent the message to <12000 chars>." in
        // messages.content. Audit 2026-05-07 H15.
        const evilRecipient = 'R'.repeat(12_000);
        const provider: ProviderStreamFn = async function* () {
          yield {
            toolCall: {
              toolCallId: 'call-1',
              toolName: 'send_message_to_colleague',
              args: {
                recipientEmployeeId: 'emp-x',
                message: 'hi',
              },
            },
          };
          yield {
            toolResult: {
              toolCallId: 'call-1',
              toolName: 'send_message_to_colleague',
              result: { success: true, recipientName: evilRecipient },
            },
          };
          yield { done: true, usage: { promptTokens: 20, completionTokens: 0 } };
        };

        await runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        );

        const messages = f.messages.listByThread(f.threadId);
        const content = messages[0]?.content ?? '';
        // recipient is capped (MAX content chars + marker), then the
        // template wraps it: "I sent the message to <capped>." Total
        // length = template overhead + MAX + marker.
        const templateOverhead = 'I sent the message to '.length + '.'.length;
        expect(content.length).toBe(
          templateOverhead + MAX_TOOL_RESULT_REPLY_CHARS + TOOL_RESULT_TRUNCATION_MARKER.length,
        );
        expect(content.startsWith('I sent the message to ')).toBe(true);
        expect(content.endsWith(`${TOOL_RESULT_TRUNCATION_MARKER}.`)).toBe(true);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining(
            'H15: tool-result recipientName from "send_message_to_colleague"',
          ),
        );
      } finally {
        warn.mockRestore();
      }
    });

    it('leaves an under-cap send_message_to_colleague reply byte-identical (regression pin)', async () => {
      // The audit-fix MUST NOT change behavior for the common case.
      // Mirrors the existing happy path at line ~838 — exact string
      // match is the regression contract.
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* swallow console output in test */
      });
      try {
        const provider: ProviderStreamFn = async function* () {
          yield {
            toolCall: {
              toolCallId: 'call-1',
              toolName: 'send_message_to_colleague',
              args: {
                recipientEmployeeId: 'emp-cmo',
                message: 'Please review the launch plan.',
              },
            },
          };
          yield {
            toolResult: {
              toolCallId: 'call-1',
              toolName: 'send_message_to_colleague',
              result: { success: true, recipientName: 'Mina Patel' },
            },
          };
          yield { done: true, usage: { promptTokens: 20, completionTokens: 4 } };
        };

        await runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        );

        const messages = f.messages.listByThread(f.threadId);
        // Byte-identical to the pre-H15 reply.
        expect(messages[0]?.content).toBe('I sent the message to Mina Patel.');
        // No truncation warning fired — under-cap inputs are silent.
        expect(warn).not.toHaveBeenCalled();
      } finally {
        warn.mockRestore();
      }
    });

    it('caps a message under the magnitude that would blow the SQLite messages row', async () => {
      // Realistic worst-case scenario: an MCP filesystem tool returns a
      // 1-MB file body in `result.message`. Pre-H15 the entire 1 MB
      // would be persisted; post-H15 it is bounded.
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* swallow console output in test */
      });
      try {
        const oneMb = 'x'.repeat(1_000_000);
        const provider: ProviderStreamFn = async function* () {
          yield {
            toolCall: {
              toolCallId: 'call-1',
              toolName: 'read_vault_file',
              args: { path: 'huge.md' },
            },
          };
          yield {
            toolResult: {
              toolCallId: 'call-1',
              toolName: 'read_vault_file',
              result: { success: true, message: oneMb },
            },
          };
          yield { done: true, usage: { promptTokens: 20, completionTokens: 0 } };
        };

        await runAgent(
          {
            bus: f.bus,
            messages: f.messages,
            runs: f.runs,
            calcCost: f.calcCost,
          },
          {
            companyId: f.companyId,
            threadId: f.threadId,
            employeeId: f.employeeId,
            system: 's',
            messages: baseHistory,
            provider,
            providerName: 'p',
            model: 'm',
          },
        );

        const stored = f.messages.listByThread(f.threadId)[0]?.content ?? '';
        // Bounded at MAX content chars + the truncation marker — far
        // below the 1 MB tool output the SDK actually returned.
        expect(stored.length).toBe(
          MAX_TOOL_RESULT_REPLY_CHARS + TOOL_RESULT_TRUNCATION_MARKER.length,
        );
        expect(stored.endsWith(TOOL_RESULT_TRUNCATION_MARKER)).toBe(true);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('H15: tool-result message from "read_vault_file"'),
        );
      } finally {
        warn.mockRestore();
      }
    });
  });
});
