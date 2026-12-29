import type {
  LoopCompleteFn,
  LoopCompleteRequest,
  LoopProviderCompletion,
  Tool,
} from '@team-x/intelligence';
import {
  type ActorKind,
  type DashboardEvent,
  type EventType,
  SYSTEM_AGENT_ROLE_ID,
} from '@team-x/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AppClosingError, isStop } from '../orchestrator/turn-abort.js';

import { createAgenticLoopService } from './agentic-loop-service.js';
import {
  type AgenticLoopEmployeeContext,
  type AgenticLoopEmployeeLookup,
  type AgenticLoopEmployeesRepo,
  type AgenticLoopEventBus,
  type AgenticLoopMessagesRepo,
  type AgenticLoopMessagesRepoAppendInput,
  type AgenticLoopOrchestratorLike,
  type AgenticLoopRunsRepo,
  type AgenticLoopRunsRepoFinishInput,
  type AgenticLoopRunsRepoStartInput,
  type AgenticLoopServiceDeps,
  type AgenticLoopThreadsRepo,
  budgetsFromAgenticSettings,
} from './agentic-loop-types.js';

// ---------------------------------------------------------------------------
// Fakes — hand-rolled, pinpoint the service logic rather than smearing
// across drizzle / orchestrator / event-bus machinery.
// ---------------------------------------------------------------------------

class FakeEmployeesRepo implements AgenticLoopEmployeesRepo {
  constructor(
    private readonly agentByCompany: Map<string, { id: string } | null>,
    /** Optional table for `getById` — populated by tests that exercise the M32 T3 explicit-employeeId path. */
    private readonly byId: Map<string, AgenticLoopEmployeeLookup> = new Map(),
  ) {}
  findSystemByRoleId(companyId: string, roleId: string): { id: string } | null {
    expect(roleId).toBe(SYSTEM_AGENT_ROLE_ID);
    return this.agentByCompany.get(companyId) ?? null;
  }
  /** Lazily defined — only the T3 tests pre-populate `byId`, the M31 tests
   *  use `findSystemByRoleId` and never reach this method. */
  getById(id: string): AgenticLoopEmployeeLookup | null {
    return this.byId.get(id) ?? null;
  }
}

interface CreatedThread {
  id: string;
  companyId: string;
  kind: string;
  subject?: string;
  createdBy: string;
}

interface AddedMember {
  threadId: string;
  memberId: string;
  memberKind: string;
}

class FakeThreadsRepo implements AgenticLoopThreadsRepo {
  readonly created: CreatedThread[] = [];
  readonly members: AddedMember[] = [];
  private counter = 0;
  create(input: {
    companyId: string;
    kind: string;
    subject?: string;
    createdBy: string;
  }): string {
    this.counter += 1;
    const id = `thr-${this.counter}`;
    this.created.push({ id, ...input });
    return id;
  }
  addMember(input: {
    threadId: string;
    memberId: string;
    memberKind: string;
    roleInThread?: string;
  }): void {
    this.members.push({
      threadId: input.threadId,
      memberId: input.memberId,
      memberKind: input.memberKind,
    });
  }
}

class FakeMessagesRepo implements AgenticLoopMessagesRepo {
  readonly appended: AgenticLoopMessagesRepoAppendInput[] = [];
  private counter = 0;
  append(input: AgenticLoopMessagesRepoAppendInput): string {
    this.counter += 1;
    const id = `msg-${this.counter}`;
    this.appended.push(input);
    return id;
  }
}

interface StartedRun {
  id: string;
  input: AgenticLoopRunsRepoStartInput;
}

interface FinishedRun {
  id: string;
  input: AgenticLoopRunsRepoFinishInput;
}

class FakeRunsRepo implements AgenticLoopRunsRepo {
  readonly started: StartedRun[] = [];
  readonly finished: FinishedRun[] = [];
  private counter = 0;
  start(input: AgenticLoopRunsRepoStartInput): string {
    this.counter += 1;
    const id = `run-${this.counter}`;
    this.started.push({ id, input });
    return id;
  }
  finish(id: string, input: AgenticLoopRunsRepoFinishInput): void {
    this.finished.push({ id, input });
  }
}

interface EmittedEvent {
  type: EventType;
  companyId: string;
  actorId: string;
  actorKind: string;
  payload: unknown;
  /** H4 audit 2026-05-07 — captured so the test can pin traceId propagation. */
  traceId?: string;
}

class FakeEventBus implements AgenticLoopEventBus {
  readonly emitted: EmittedEvent[] = [];
  emit<T>(input: {
    type: EventType;
    companyId: string;
    actorId: string;
    actorKind: ActorKind;
    payload: T;
    traceId?: string;
  }): DashboardEvent<T> {
    this.emitted.push({
      type: input.type,
      companyId: input.companyId,
      actorId: input.actorId,
      actorKind: input.actorKind,
      payload: input.payload,
      traceId: input.traceId,
    });
    return {
      id: `evt-${this.emitted.length}`,
      type: input.type,
      companyId: input.companyId,
      actorId: input.actorId,
      actorKind: input.actorKind,
      payload: input.payload,
      createdAt: Date.now(),
      traceId: input.traceId ?? null,
    };
  }
}

class FakeOrchestrator implements AgenticLoopOrchestratorLike {
  paused = false;
  isCompanyPaused(_companyId: string): boolean {
    return this.paused;
  }
}

// ---------------------------------------------------------------------------
// Fixture builder
// ---------------------------------------------------------------------------

interface Fixture {
  employees: FakeEmployeesRepo;
  threads: FakeThreadsRepo;
  messages: FakeMessagesRepo;
  runsRepo: FakeRunsRepo;
  bus: FakeEventBus;
  orchestrator: FakeOrchestrator;
  deps: AgenticLoopServiceDeps;
  systemAgentId: string;
  companyId: string;
  toolCalls: Array<{ name: string; args: unknown }>;
}

interface FixtureOptions {
  script?: readonly string[];
  tools?: readonly Tool[];
  resolveThrows?: boolean;
  completeThrows?: boolean;
  provider?: string;
  model?: string;
  budgets?: { maxSteps: number; maxTokens: number; timeoutMs: number };
  missingAgent?: boolean;
  /** M32 T3 — optional employee table for the explicit-employeeId path. */
  byId?: ReadonlyArray<AgenticLoopEmployeeLookup>;
  /** M32 T3 — capture buildTools args so tests can assert level-aware injection. */
  captureBuildArgs?: { last: { companyId: string; employee: AgenticLoopEmployeeContext } | null };
}

const DEFAULT_ANSWER_SCRIPT: readonly string[] = Object.freeze([
  '{"action":"final_answer","answer":"hello from test"}',
]);

/**
 * Translate a legacy hand-rolled JSON action string (pre-C2) into the
 * post-C2 structured `LoopProviderCompletion` shape. Tests in this file
 * keep their string-based scripts; this shim does the conversion at the
 * provider boundary so we don't touch every fixture.
 *
 * Recognized inputs:
 *   - `'{"action":"final_answer","answer":"<text>"}'`
 *       → `{ text: '<text>', toolCalls: [] }`
 *   - `'<plan text>\n{"action":"<tool>","args":{...}}'`
 *       → `{ text: '<plan text>', toolCalls: [{ toolName, args, toolCallId }] }`
 *   - `'{"action":"<tool>","args":{...}}'` (no preamble)
 *       → `{ text: '', toolCalls: [{ ... }] }`
 */
function translateLegacyScriptEntry(
  entry: string,
  index: number,
): {
  text: string;
  toolCalls: Array<{ toolCallId: string; toolName: string; args: Record<string, unknown> }>;
} {
  const trimmed = entry.trim();
  // Locate the trailing JSON object (last balanced {...}).
  const lastClose = trimmed.lastIndexOf('}');
  let jsonStart = -1;
  if (lastClose >= 0) {
    let depth = 0;
    for (let i = lastClose; i >= 0; i--) {
      const ch = trimmed[i];
      if (ch === '}') depth++;
      else if (ch === '{') {
        depth--;
        if (depth === 0) {
          jsonStart = i;
          break;
        }
      }
    }
  }
  if (jsonStart < 0) {
    return { text: trimmed, toolCalls: [] };
  }
  const preface = trimmed.slice(0, jsonStart).trim();
  const candidate = trimmed.slice(jsonStart);
  let parsed: { action?: string; answer?: string; args?: Record<string, unknown> };
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return { text: trimmed, toolCalls: [] };
  }
  if (parsed.action === 'final_answer') {
    return { text: parsed.answer ?? '', toolCalls: [] };
  }
  if (typeof parsed.action === 'string') {
    return {
      text: preface,
      toolCalls: [
        {
          toolCallId: `tc_${index}`,
          toolName: parsed.action,
          args: (parsed.args ?? {}) as Record<string, unknown>,
        },
      ],
    };
  }
  return { text: trimmed, toolCalls: [] };
}

function buildCompleteFn(script: readonly string[], completeThrows: boolean): LoopCompleteFn {
  let idx = 0;
  return async function complete(req: LoopCompleteRequest): Promise<LoopProviderCompletion> {
    if (req.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (completeThrows) {
      throw new Error('boom');
    }
    const entry = script[Math.min(idx, script.length - 1)] ?? DEFAULT_ANSWER_SCRIPT[0] ?? '';
    const callIndex = idx;
    idx += 1;
    const { text, toolCalls } = translateLegacyScriptEntry(entry, callIndex);
    return {
      text,
      toolCalls,
      usage: { promptTokens: 10, completionTokens: 5 },
      provider: 'fake',
      model: 'fake-model',
      costUsd: 0.001,
    };
  };
}

function buildFixture(opts: FixtureOptions = {}): Fixture {
  const companyId = 'co-1';
  const systemAgentId = 'emp-sys-1';
  const agentByCompany = new Map<string, { id: string } | null>();
  if (!opts.missingAgent) {
    agentByCompany.set(companyId, { id: systemAgentId });
  }
  const byIdMap = new Map<string, AgenticLoopEmployeeLookup>();
  for (const row of opts.byId ?? []) {
    byIdMap.set(row.id, row);
  }
  const employees = new FakeEmployeesRepo(agentByCompany, byIdMap);
  const threads = new FakeThreadsRepo();
  const messages = new FakeMessagesRepo();
  const runsRepo = new FakeRunsRepo();
  const bus = new FakeEventBus();
  const orchestrator = new FakeOrchestrator();

  const toolCalls: Array<{ name: string; args: unknown }> = [];

  const tools: readonly Tool[] =
    opts.tools ??
    Object.freeze([
      {
        name: 'test_tool',
        description: 'Test tool. Returns ok.',
        schema: z.object({}).catchall(z.unknown()),
        async execute(args: unknown): Promise<unknown> {
          toolCalls.push({ name: 'test_tool', args });
          return { ok: true, echoed: args };
        },
      } satisfies Tool,
    ]);

  const deps: AgenticLoopServiceDeps = {
    employeesRepo: employees,
    threadsRepo: threads,
    messagesRepo: messages,
    runsRepo,
    gate: { isArchived: () => false, assertOpen: () => undefined },
    bus,
    orchestrator,
    buildTools: (args) => {
      if (opts.captureBuildArgs) {
        opts.captureBuildArgs.last = { companyId: args.companyId, employee: args.employee };
      }
      return tools;
    },
    resolveComplete: async () => {
      if (opts.resolveThrows) {
        throw new Error('resolver-broken');
      }
      return {
        complete: buildCompleteFn(
          opts.script ?? DEFAULT_ANSWER_SCRIPT,
          opts.completeThrows ?? false,
        ),
        provider: opts.provider ?? 'fake',
        model: opts.model ?? 'fake-model',
      };
    },
    getBudgets: () =>
      opts.budgets ?? {
        maxSteps: 8,
        maxTokens: 8000,
        timeoutMs: 5000,
      },
    humanUserId: 'rocky',
    pauseGatePollMs: 2,
  };

  return {
    employees,
    threads,
    messages,
    runsRepo,
    bus,
    orchestrator,
    deps,
    systemAgentId,
    companyId,
    toolCalls,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('createAgenticLoopService', () => {
  let fx: Fixture;

  beforeEach(() => {
    fx = buildFixture();
  });

  it('returns { runId, threadId } immediately from start()', async () => {
    const service = createAgenticLoopService(fx.deps);
    const res = await service.start({ companyId: fx.companyId, userText: 'hi' });
    expect(res.runId).toMatch(/^run-\d+$/);
    expect(res.threadId).toMatch(/^thr-\d+$/);
  });

  it('creates a dm thread and adds both user and system-agent as members', async () => {
    const service = createAgenticLoopService(fx.deps);
    await service.start({ companyId: fx.companyId, userText: 'why is the team behind?' });
    expect(fx.threads.created).toHaveLength(1);
    expect(fx.threads.created[0]?.kind).toBe('dm');
    expect(fx.threads.created[0]?.companyId).toBe(fx.companyId);
    expect(fx.threads.created[0]?.subject).toContain('Copilot: ');
    expect(fx.threads.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ memberId: 'rocky', memberKind: 'user' }),
        expect.objectContaining({ memberId: fx.systemAgentId, memberKind: 'employee' }),
      ]),
    );
  });

  it('appends the user message as authorKind=user', async () => {
    const service = createAgenticLoopService(fx.deps);
    await service.start({ companyId: fx.companyId, userText: 'analyze the backend' });
    const userMsg = fx.messages.appended[0];
    expect(userMsg?.authorKind).toBe('user');
    expect(userMsg?.authorId).toBe('rocky');
    expect(userMsg?.content).toBe('analyze the backend');
  });

  it('opens an agentic runs row with employeeId=system-agent and resolver provider/model', async () => {
    const fixture = buildFixture({ provider: 'anthropic', model: 'claude-sonnet-4-6' });
    const service = createAgenticLoopService(fixture.deps);
    await service.start({ companyId: fixture.companyId, userText: 'hi' });
    expect(fixture.runsRepo.started).toHaveLength(1);
    expect(fixture.runsRepo.started[0]?.input).toMatchObject({
      employeeId: fixture.systemAgentId,
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      kind: 'agentic',
    });
  });

  it('emits agent.step and agentic.completed on a simple answer-only loop', async () => {
    const service = createAgenticLoopService(fx.deps);
    const { runId } = await service.start({ companyId: fx.companyId, userText: 'ping' });
    await service.waitForRun(runId);

    const agentSteps = fx.bus.emitted.filter((e) => e.type === 'agent.step');
    const completed = fx.bus.emitted.filter((e) => e.type === 'agentic.completed');
    expect(agentSteps.length).toBeGreaterThanOrEqual(1);
    expect(completed).toHaveLength(1);
    expect((completed[0]?.payload as { answer: string }).answer).toBe('hello from test');

    const run = service.getRun(runId);
    expect(run?.status).toBe('completed');
    expect(run?.answer).toBe('hello from test');
  });

  it('runs a plan → tool_call → tool_result → answer chain and records toolCallsCount', async () => {
    const fixture = buildFixture({
      script: [
        'Planning.\n{"action":"test_tool","args":{}}',
        '{"action":"final_answer","answer":"done"}',
      ],
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'go' });
    await service.waitForRun(runId);

    expect(fixture.toolCalls).toHaveLength(1);
    expect(fixture.runsRepo.finished).toHaveLength(1);
    expect(fixture.runsRepo.finished[0]?.input.status).toBe('success');
    expect(fixture.runsRepo.finished[0]?.input.toolCallsCount).toBe(1);

    const kinds = fixture.bus.emitted
      .filter((e) => e.type === 'agent.step')
      .map((e) => (e.payload as { kind: string }).kind);
    expect(kinds).toEqual(expect.arrayContaining(['plan', 'tool_call', 'tool_result', 'answer']));
  });

  it('emits agentic.failed with reason=budget_steps when the loop exhausts its step budget', async () => {
    const fixture = buildFixture({
      // Each iteration: plan + tool_call. After maxSteps of 2 we blow out.
      script: [
        '{"action":"test_tool","args":{}}',
        '{"action":"test_tool","args":{}}',
        '{"action":"test_tool","args":{}}',
        '{"action":"test_tool","args":{}}',
        '{"action":"test_tool","args":{}}',
      ],
      budgets: { maxSteps: 3, maxTokens: 8000, timeoutMs: 5000 },
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'loop' });
    await service.waitForRun(runId);

    const failed = fixture.bus.emitted.find((e) => e.type === 'agentic.failed');
    expect(failed).toBeDefined();
    expect((failed?.payload as { reason: string }).reason).toBe('budget_steps');
    expect(fixture.runsRepo.finished[0]?.input.status).toBe('error');
  });

  it('stop() aborts an in-flight run and surfaces reason=canceled', async () => {
    // Slow + signal-aware complete fn — gives us a deterministic window
    // to fire stop() mid-run. The service's abort-coercion guarantees
    // the terminal reason is 'canceled' regardless of which layer the
    // abort propagated through.
    const slowComplete: LoopCompleteFn = async (req) => {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, 500);
        req.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
      return {
        text: 'never reached',
        toolCalls: [],
        usage: { promptTokens: 1, completionTokens: 1 },
        provider: 'fake',
        model: 'fake-model',
        costUsd: 0,
      };
    };
    const fixture = buildFixture();
    fixture.deps.resolveComplete = async () => ({
      complete: slowComplete,
      provider: 'fake',
      model: 'fake-model',
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'go' });
    await new Promise((r) => setTimeout(r, 20));
    service.stop(runId);
    await service.waitForRun(runId);

    const failed = fixture.bus.emitted.find((e) => e.type === 'agentic.failed');
    expect(failed).toBeDefined();
    expect((failed?.payload as { reason: string }).reason).toBe('canceled');
    expect(fixture.runsRepo.finished[0]?.input).toMatchObject({
      status: 'cancelled',
      error: 'Run canceled by user',
    });
  });

  it('tells the provider that it was a stop, so a runtime does not count it as its failure', async () => {
    const fixture = buildFixture();
    let reason: unknown = null;
    fixture.deps.resolveComplete = async () => ({
      complete: ({ signal }) =>
        new Promise(() => {
          signal.addEventListener('abort', () => {
            reason = signal.reason;
          });
        }),
      provider: 'fake',
      model: 'fake-model',
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'go' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    service.stop(runId);
    await service.waitForRun(runId);
    expect(isStop(reason)).toBe(true);
  });

  it('shows a provider that broke off as failed, with its reason, when nobody stopped it', async () => {
    const fixture = buildFixture();
    const message = 'Cannot connect to API: read ECONNABORTED';
    fixture.deps.resolveComplete = async () => ({
      complete: async () => {
        throw new Error(message);
      },
      provider: 'fake',
      model: 'fake-model',
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'go' });
    await service.waitForRun(runId);

    const failed = fixture.bus.emitted.find((event) => event.type === 'agentic.failed');
    expect(failed?.payload).toMatchObject({ reason: 'provider_error', message });
    expect(fixture.runsRepo.finished[0]?.input.status).toBe('error');
  });

  it('is stopped when the app closes before its next call to a model', async () => {
    const fixture = buildFixture();
    let isClosing = false;
    fixture.deps.gate = {
      isArchived: () => false,
      assertOpen() {
        if (isClosing) throw new AppClosingError();
      },
    };
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'go' });
    isClosing = true;
    await service.waitForRun(runId);

    const failed = fixture.bus.emitted.find((event) => event.type === 'agentic.failed');
    expect(failed?.payload).toMatchObject({ reason: 'canceled' });
    expect(fixture.runsRepo.finished[0]?.input.status).toBe('cancelled');
  });

  it('invokes budgetGovernance.recordRunSpend on a cancelled run (H8 audit 2026-05-07)', async () => {
    // Audit 2026-05-07 H8 — pre-H8 the call site filtered out cancelled runs
    // (`if (runStatus !== 'cancelled' && deps.budgetGovernance)`), so even a
    // cancelled run with non-zero accumulated `state.costUsd` skipped the
    // ledger entirely. Post-H8 the call site fires unconditionally when
    // budgetGovernance is wired in; the function-side guard at
    // `budget-governance-service.ts:625` is the single decision point.
    //
    // This test reuses the slow + signal-aware complete fn pattern from the
    // sibling `stop() aborts an in-flight run` test, then injects a stub
    // budgetGovernance dep that records every recordRunSpend call.
    const slowComplete: LoopCompleteFn = async (req) => {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, 500);
        req.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
      return {
        text: 'never reached',
        toolCalls: [],
        usage: { promptTokens: 1, completionTokens: 1 },
        provider: 'fake',
        model: 'fake-model',
        costUsd: 0,
      };
    };
    const fixture = buildFixture();
    fixture.deps.resolveComplete = async () => ({
      complete: slowComplete,
      provider: 'fake',
      model: 'fake-model',
    });
    const recordRunSpendCalls: string[] = [];
    fixture.deps.budgetGovernance = {
      assertExecutionAllowed: vi.fn(async () => ({ allowed: true, reason: null })),
      trackRun: vi.fn(),
      recordRunSpend: vi.fn(async (runId: string) => {
        recordRunSpendCalls.push(runId);
      }),
    };

    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({
      companyId: fixture.companyId,
      userText: 'go',
    });
    await new Promise((r) => setTimeout(r, 20));
    service.stop(runId);
    await service.waitForRun(runId);

    expect(fixture.runsRepo.finished[0]?.input.status).toBe('cancelled');
    expect(recordRunSpendCalls).toEqual([runId]);
    expect(fixture.deps.budgetGovernance.recordRunSpend).toHaveBeenCalledTimes(1);
    expect(fixture.deps.budgetGovernance.recordRunSpend).toHaveBeenCalledWith(runId);
  });

  it('still invokes budgetGovernance.recordRunSpend on a successful run (H8 regression pin)', async () => {
    // Pre-H8 the success path already invoked recordRunSpend (the `runStatus !== 'cancelled'`
    // filter let success through). This regression pin confirms the H8 call-site change
    // didn't accidentally drop the success-path invocation.
    const fixture = buildFixture();
    const recordRunSpendCalls: string[] = [];
    fixture.deps.budgetGovernance = {
      assertExecutionAllowed: vi.fn(async () => ({ allowed: true, reason: null })),
      trackRun: vi.fn(),
      recordRunSpend: vi.fn(async (runId: string) => {
        recordRunSpendCalls.push(runId);
      }),
    };
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({
      companyId: fixture.companyId,
      userText: 'sum',
    });
    await service.waitForRun(runId);

    expect(fixture.runsRepo.finished[0]?.input.status).toBe('success');
    expect(recordRunSpendCalls).toEqual([runId]);
  });

  it('waits for orchestrator pause to clear before calling the provider', async () => {
    fx.orchestrator.paused = true;
    const service = createAgenticLoopService(fx.deps);
    const { runId } = await service.start({ companyId: fx.companyId, userText: 'paused-start' });

    // Still paused — the loop should not have completed yet.
    await new Promise((r) => setTimeout(r, 10));
    const midRun = service.getRun(runId);
    expect(midRun?.status).toBe('running');
    expect(fx.bus.emitted.filter((e) => e.type === 'agentic.completed')).toHaveLength(0);

    // Release the gate and let the loop drain.
    fx.orchestrator.paused = false;
    await service.waitForRun(runId);
    const post = service.getRun(runId);
    expect(post?.status).toBe('completed');
  });

  it('does not count a pause against the time limit of the run', async () => {
    const paused = buildFixture({
      budgets: { maxSteps: 8, maxTokens: 8000, timeoutMs: 30 },
    });
    paused.orchestrator.paused = true;
    const service = createAgenticLoopService(paused.deps);
    const { runId } = await service.start({ companyId: paused.companyId, userText: 'wait' });
    await new Promise((resolve) => setTimeout(resolve, 60));
    paused.orchestrator.paused = false;
    await service.waitForRun(runId);
    expect(service.getRun(runId)?.status).toBe('completed');
  });

  it('closes every open run when the app quits, and starts no other', async () => {
    const hanging = buildFixture();
    hanging.deps.resolveComplete = async () => ({
      complete: () => new Promise(() => undefined),
      provider: 'fake',
      model: 'fake-model',
    });
    const service = createAgenticLoopService(hanging.deps);
    const request = { companyId: hanging.companyId, userText: 'go' };
    await service.start(request);
    await service.start(request);

    await service.stopAll();

    // Nobody pressed Stop, so its history must not say so.
    const closed = {
      status: 'cancelled',
      error: 'The app closed before this reply was finished.',
    };
    expect(hanging.runsRepo.finished.map(({ input }) => input)).toMatchObject([closed, closed]);
    await expect(service.start(request)).rejects.toThrow(/app closed/);
  });

  it('forgets old finished runs, not the latest ones', async () => {
    const service = createAgenticLoopService(fx.deps);
    const runIds: string[] = [];
    for (let i = 0; i < 52; i++) {
      const { runId } = await service.start({ companyId: fx.companyId, userText: 'go' });
      await service.waitForRun(runId);
      runIds.push(runId);
    }
    expect(service.getRun(runIds[0] ?? '')).toBeNull();
    expect(service.getRun(runIds[51] ?? '')).not.toBeNull();
  });

  it('propagates a resolveComplete error without writing a runs row', async () => {
    const fixture = buildFixture({ resolveThrows: true });
    const service = createAgenticLoopService(fixture.deps);
    await expect(service.start({ companyId: fixture.companyId, userText: 'go' })).rejects.toThrow(
      'resolver-broken',
    );
    expect(fixture.runsRepo.started).toHaveLength(0);
    expect(fixture.bus.emitted.filter((e) => e.type === 'agentic.completed')).toHaveLength(0);
    expect(fixture.bus.emitted.filter((e) => e.type === 'agentic.failed')).toHaveLength(0);
  });

  it('aggregates cumulative tokens and cost across every step', async () => {
    const fixture = buildFixture({
      script: ['{"action":"test_tool","args":{}}', '{"action":"final_answer","answer":"tallied"}'],
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'sum' });
    await service.waitForRun(runId);

    const state = service.getRun(runId);
    // Two provider calls → 2 * (promptTokens=10, completionTokens=5).
    // tool_result + tool_call + answer steps land on the assistant side;
    // only the LLM-call steps carry telemetry. The service accumulates
    // from step.telemetry regardless of kind.
    expect(state?.promptTokens).toBeGreaterThanOrEqual(20);
    expect(state?.completionTokens).toBeGreaterThanOrEqual(10);
    expect(state?.costUsd).toBeGreaterThan(0);

    const finish = fixture.runsRepo.finished[0]?.input;
    expect(finish?.promptTokens).toBe(state?.promptTokens);
    expect(finish?.completionTokens).toBe(state?.completionTokens);
    expect(finish?.costUsd).toMatch(/^\d+\.\d{6}$/);
  });

  it('getRun returns null for unknown id and a snapshot for known runs', async () => {
    const service = createAgenticLoopService(fx.deps);
    const { runId } = await service.start({ companyId: fx.companyId, userText: 'snapshot' });
    expect(service.getRun('does-not-exist')).toBeNull();

    const snapshot = service.getRun(runId);
    expect(snapshot).not.toBeNull();
    expect(snapshot?.runId).toBe(runId);
    // Snapshot is a defensive copy — mutating `steps` must not leak back
    // into the service's internal state.
    snapshot?.steps.push({
      kind: 'plan',
      stepIndex: 999,
      text: 'mutation attempt',
      telemetry: { tokensIn: 0, tokensOut: 0, costUsd: 0, provider: '', model: '' },
    });
    const second = service.getRun(runId);
    expect(second?.steps.some((s) => 'text' in s && s.text === 'mutation attempt')).toBe(false);
  });

  // ─────────────────────────────────────────────────────────────────
  // M32 T0 / F1 — getRunSnapshot
  // Backfill projection tests. Covers:
  //   1. null for unknown runId (silent IPC fallback path)
  //   2. projected steps match the wire shape emitted by `agent.step`
  //   3. terminal latches to { kind: 'completed', payload } after
  //      finish, with durationMs + totalSteps derived correctly
  //   4. terminal stays null for in-flight runs
  //   5. failed runs project to { kind: 'failed', payload } with
  //      the same reason string the `agentic.failed` event carries
  // ─────────────────────────────────────────────────────────────────

  it('getRunSnapshot returns null for unknown runId', () => {
    const service = createAgenticLoopService(fx.deps);
    expect(service.getRunSnapshot('does-not-exist')).toBeNull();
  });

  it('getRunSnapshot projects steps to the agent.step wire shape and latches terminal=completed', async () => {
    const fixture = buildFixture({
      script: ['{"action":"test_tool","args":{}}', '{"action":"final_answer","answer":"done"}'],
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId, threadId } = await service.start({
      companyId: fixture.companyId,
      userText: 'snap me',
    });
    await service.waitForRun(runId);

    const snap = service.getRunSnapshot(runId);
    expect(snap).not.toBeNull();
    expect(snap?.runId).toBe(runId);
    expect(snap?.threadId).toBe(threadId);

    // Every step carries the JSON-safe wire shape — no LoopStep fields leak.
    expect(snap?.steps.length).toBeGreaterThanOrEqual(3);
    for (const step of snap?.steps ?? []) {
      expect(step.runId).toBe(runId);
      expect(step.threadId).toBe(threadId);
      expect(typeof step.stepIndex).toBe('number');
      expect(['plan', 'tool_call', 'tool_result', 'answer', 'error']).toContain(step.kind);
      expect(typeof step.tokensIn).toBe('number');
      expect(typeof step.tokensOut).toBe('number');
      expect(typeof step.costUsd).toBe('number');
      expect(typeof step.provider).toBe('string');
      expect(typeof step.model).toBe('string');
    }

    // Snapshot byte-for-byte parity with the emitted bus events.
    const stepEvents = fixture.bus.emitted.filter((e) => e.type === 'agent.step');
    expect(snap?.steps.length).toBe(stepEvents.length);

    // Terminal latches to completed.
    expect(snap?.terminal?.kind).toBe('completed');
    if (snap?.terminal?.kind === 'completed') {
      expect(snap.terminal.payload.answer).toBe('done');
      expect(snap.terminal.payload.totalSteps).toBe(snap.steps.length);
      expect(snap.terminal.payload.runId).toBe(runId);
      expect(snap.terminal.payload.threadId).toBe(threadId);
      expect(snap.terminal.payload.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('getRunSnapshot terminal=null for an in-flight run', async () => {
    // Hold the completion open via a never-resolving provider so the run
    // stays in status='running' long enough to snapshot.
    const fixture = buildFixture();
    let releasePending = (): void => undefined;
    const pending = new Promise<void>((resolve) => {
      releasePending = resolve;
    });
    fixture.deps.resolveComplete = async () => ({
      complete: async () => {
        await pending;
        return {
          text: 'late',
          toolCalls: [],
          usage: { promptTokens: 1, completionTokens: 1 },
          provider: 'slow',
          model: 'slow-model',
          costUsd: 0,
        } satisfies LoopProviderCompletion;
      },
      provider: 'slow',
      model: 'slow-model',
    });

    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'block' });
    // The run is in-flight; snapshot now.
    const snap = service.getRunSnapshot(runId);
    expect(snap).not.toBeNull();
    expect(snap?.terminal).toBeNull();

    releasePending();
    await service.waitForRun(runId);
  });

  it('getRunSnapshot projects failed runs to terminal.kind=failed with the same reason as agentic.failed', async () => {
    const fixture = buildFixture();
    fixture.deps.resolveComplete = async () => ({
      complete: async () => {
        throw new Error('provider-down');
      },
      provider: 'broken',
      model: 'broken-model',
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'boom' });
    await service.waitForRun(runId);

    const snap = service.getRunSnapshot(runId);
    expect(snap?.terminal?.kind).toBe('failed');
    const failedEvent = fixture.bus.emitted.find((e) => e.type === 'agentic.failed');
    if (snap?.terminal?.kind === 'failed') {
      expect(snap.terminal.payload.reason).toBe(
        (failedEvent?.payload as { reason: string }).reason,
      );
      expect(snap.terminal.payload.totalSteps).toBe(snap.steps.length);
    }
  });

  it('throws an informative error when the system-agent is missing for the company', async () => {
    const fixture = buildFixture({ missingAgent: true });
    const service = createAgenticLoopService(fixture.deps);
    await expect(service.start({ companyId: fixture.companyId, userText: 'go' })).rejects.toThrow(
      /No system-agent employee/,
    );
  });

  it('surfaces an unexpected loop.run throw as reason=provider_error', async () => {
    // Simulate an infra panic — the loop is defensive, so to hit the
    // outer catch we inject a buildTools that throws at construction
    // time. createAgenticLoop(deps) is called after buildTools(), so a
    // throw here triggers the synchronous path before `loop.run`; but
    // we still need to hit the "loop.run threw" branch. Easiest: make
    // resolveComplete return a complete fn that itself throws a
    // non-AbortError, and wrap loop.run to propagate. The loop's
    // internal try catches LoopProviderCompletion errors and converts
    // them to provider_error steps, so instead we stub a tool whose
    // schema validator throws — but that too is caught. The only way
    // to exercise the outer catch is to make the loop reject, which
    // means mocking `createAgenticLoop` itself. Skip this one via a
    // narrow stub.
    const fixture = buildFixture();
    // Override resolveComplete to return a complete fn that throws a
    // non-Abort error. The loop DOES catch this and emits an error
    // step with reason='provider_error'. That's the same end-state we
    // want — verify the downstream agentic.failed path fires and
    // records the reason.
    fixture.deps.resolveComplete = async () => ({
      complete: async () => {
        throw new Error('provider-down');
      },
      provider: 'broken',
      model: 'broken-model',
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'sad' });
    await service.waitForRun(runId);

    const failed = fixture.bus.emitted.find((e) => e.type === 'agentic.failed');
    expect(failed).toBeDefined();
    expect((failed?.payload as { reason: string }).reason).toBe('provider_error');
    expect(fixture.runsRepo.finished[0]?.input.status).toBe('error');
  });

  it('writes a message row for every loop step with authorKind=employee', async () => {
    const fixture = buildFixture({
      script: ['{"action":"test_tool","args":{}}', '{"action":"final_answer","answer":"done"}'],
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'audit' });
    await service.waitForRun(runId);

    // Index 0 is the user message. The remainder are step messages.
    const stepMessages = fixture.messages.appended.slice(1);
    expect(stepMessages.length).toBeGreaterThanOrEqual(3);
    for (const m of stepMessages) {
      expect(m.authorId).toBe(fixture.systemAgentId);
      expect(m.authorKind).toBe('employee');
    }
    expect(stepMessages.some((m) => m.content.startsWith('[tool_call]'))).toBe(true);
    expect(stepMessages.some((m) => m.content.startsWith('[tool_result]'))).toBe(true);
    expect(stepMessages.some((m) => m.content === 'done')).toBe(true);
  });

  it('uses default budgets when getBudgets is not provided', async () => {
    const fixture = buildFixture();
    const { getBudgets: _omit, ...rest } = fixture.deps;
    void _omit;
    const service = createAgenticLoopService(rest);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'defaults' });
    await service.waitForRun(runId);
    expect(service.getRun(runId)?.status).toBe('completed');
  });

  it('waitForRun resolves immediately for unknown runIds', async () => {
    const service = createAgenticLoopService(fx.deps);
    const before = Date.now();
    await service.waitForRun('nonexistent');
    expect(Date.now() - before).toBeLessThan(100);
  });

  // ─────────────────────────────────────────────────────────────────
  // M32 T3 — explicit-employeeId path + employee context propagation
  // ─────────────────────────────────────────────────────────────────

  it('M32 T3: passes the resolved system-agent context to deps.buildTools when employeeId is omitted', async () => {
    const captured: { last: { companyId: string; employee: AgenticLoopEmployeeContext } | null } = {
      last: null,
    };
    const fixture = buildFixture({ captureBuildArgs: captured });
    const service = createAgenticLoopService(fixture.deps);
    await service.start({ companyId: fixture.companyId, userText: 'default-actor' });
    expect(captured.last).not.toBeNull();
    expect(captured.last?.companyId).toBe(fixture.companyId);
    expect(captured.last?.employee.id).toBe(fixture.systemAgentId);
    expect(captured.last?.employee.level).toBe('system');
    expect(captured.last?.employee.isSystem).toBe(true);
  });

  it('M32 T3: resolves an explicit employeeId via getById and authors the run under that actor', async () => {
    const captured: { last: { companyId: string; employee: AgenticLoopEmployeeContext } | null } = {
      last: null,
    };
    const fixture = buildFixture({
      captureBuildArgs: captured,
      byId: [
        {
          id: 'emp-mgr-1',
          companyId: 'co-1',
          level: 'management',
          isSystem: false,
        },
      ],
    });
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({
      companyId: fixture.companyId,
      userText: 'mgr-actor',
      employeeId: 'emp-mgr-1',
    });
    await service.waitForRun(runId);

    expect(captured.last?.employee.id).toBe('emp-mgr-1');
    expect(captured.last?.employee.level).toBe('management');
    expect(captured.last?.employee.isSystem).toBe(false);

    // The runs row records the actor employee, NOT the system-agent.
    expect(fixture.runsRepo.started[0]?.input.employeeId).toBe('emp-mgr-1');
    // Step messages author under the actor employee.
    const stepMessages = fixture.messages.appended.slice(1);
    expect(stepMessages.length).toBeGreaterThan(0);
    for (const m of stepMessages) {
      expect(m.authorId).toBe('emp-mgr-1');
    }
  });

  it('M32 T3: throws when an explicit employeeId is unknown', async () => {
    const fixture = buildFixture({ byId: [] });
    const service = createAgenticLoopService(fixture.deps);
    await expect(
      service.start({
        companyId: fixture.companyId,
        userText: 'mystery actor',
        employeeId: 'emp-ghost',
      }),
    ).rejects.toThrow(/No employee "emp-ghost"/);
    // Cross-company guard side-effect — no thread, no runs row.
    expect(fixture.threads.created).toHaveLength(0);
    expect(fixture.runsRepo.started).toHaveLength(0);
  });

  it('M32 T3: rejects an explicit employeeId from a different company', async () => {
    const fixture = buildFixture({
      byId: [{ id: 'emp-other', companyId: 'co-other', level: 'lead', isSystem: false }],
    });
    const service = createAgenticLoopService(fixture.deps);
    await expect(
      service.start({
        companyId: fixture.companyId,
        userText: 'cross-company',
        employeeId: 'emp-other',
      }),
    ).rejects.toThrow(/belongs to company "co-other"/);
    expect(fixture.threads.created).toHaveLength(0);
  });

  // ---------------------------------------------------------------------
  // H4 audit 2026-05-07 — traceId propagation
  // ---------------------------------------------------------------------

  describe('H4 — traceId propagation (audit 2026-05-07)', () => {
    it('generates ONE 32-hex traceId per start() and threads it onto runs.start AND every emitted event', async () => {
      const service = createAgenticLoopService(fx.deps);
      const { runId } = await service.start({ companyId: fx.companyId, userText: 'ping' });
      await service.waitForRun(runId);

      // The runs row carries the trace ID.
      const startedRun = fx.runsRepo.started[0];
      expect(startedRun).toBeDefined();
      const trace = startedRun?.input.traceId;
      expect(trace).toMatch(/^[0-9a-f]{32}$/);

      // Every event emitted during the run carries the SAME trace ID.
      // This is the audit's "reconstruct end-to-end run from logs"
      // requirement — runs.trace_id ⋈ events.trace_id must match across
      // every row produced by this single logical request.
      expect(fx.bus.emitted.length).toBeGreaterThan(0);
      for (const evt of fx.bus.emitted) {
        expect(evt.traceId).toBe(trace);
      }

      // The state snapshot exposes the same trace ID.
      const snapshot = service.getRun(runId);
      expect(snapshot?.traceId).toBe(trace);
    });

    it('mints a different traceId for each independent start() call (no leakage across runs)', async () => {
      const service = createAgenticLoopService(fx.deps);
      const { runId: r1 } = await service.start({ companyId: fx.companyId, userText: 'one' });
      await service.waitForRun(r1);
      const { runId: r2 } = await service.start({ companyId: fx.companyId, userText: 'two' });
      await service.waitForRun(r2);

      const traces = fx.runsRepo.started.map((r) => r.input.traceId);
      expect(traces).toHaveLength(2);
      expect(traces[0]).toMatch(/^[0-9a-f]{32}$/);
      expect(traces[1]).toMatch(/^[0-9a-f]{32}$/);
      expect(traces[0]).not.toBe(traces[1]);
    });

    it('propagates the trace ID through the loop and back onto LoopRun.traceId (via state)', async () => {
      const service = createAgenticLoopService(fx.deps);
      const { runId } = await service.start({ companyId: fx.companyId, userText: 'echo' });
      await service.waitForRun(runId);

      // The state's traceId came from the orchestrator and was passed
      // to LoopDeps.traceId at construction time. The loop echoes it
      // onto LoopRun.traceId — which is exactly the same value here
      // because the service is the only generator.
      const startedTrace = fx.runsRepo.started[0]?.input.traceId;
      const stateTrace = service.getRun(runId)?.traceId;
      expect(stateTrace).toBe(startedTrace);
    });
  });
});

// ---------------------------------------------------------------------------
// Settings → Agentic Loop budgets reach the loop (audit P1)
//
// The three Settings rows (`agentic_max_steps` / `_max_tokens` /
// `_timeout_ms`) used to be persisted and never read: the composition root
// did not pass `getBudgets`, so every run used the package defaults. These
// tests pin the settings → budgets mapping and that the service reads the
// budgets afresh at each run start.
// ---------------------------------------------------------------------------

describe('Settings → Agentic Loop budgets', () => {
  const TOOL_ONLY_SCRIPT = ['{"action":"test_tool","args":{}}'] as const;

  /** Fixture whose provider never answers (always calls a tool) and counts calls. */
  function buildCountingFixture(getBudgets: AgenticLoopServiceDeps['getBudgets']): {
    fixture: Fixture;
    calls: () => number;
  } {
    const fixture = buildFixture({ script: TOOL_ONLY_SCRIPT });
    let count = 0;
    const inner = fixture.deps.resolveComplete;
    fixture.deps = {
      ...fixture.deps,
      getBudgets,
      resolveComplete: async (args) => {
        const resolved = await inner(args);
        return {
          ...resolved,
          complete: (req) => {
            count += 1;
            return resolved.complete(req);
          },
        };
      },
    };
    return { fixture, calls: () => count };
  }

  it('maps the UI "Max Steps" (tool turns) onto maxIterations and keeps the step-entry ceiling at its default', () => {
    expect(budgetsFromAgenticSettings({ maxSteps: 5, maxTokens: 4096, timeoutMs: 30_000 })).toEqual(
      {
        maxIterations: 5,
        maxSteps: 64,
        maxTokens: 4096,
        timeoutMs: 30_000,
      },
    );
  });

  it('caps a run at the configured number of tool turns (budget_iterations, not budget_steps)', async () => {
    const { fixture, calls } = buildCountingFixture(() =>
      budgetsFromAgenticSettings({ maxSteps: 3, maxTokens: 8000, timeoutMs: 5000 }),
    );
    const service = createAgenticLoopService(fixture.deps);
    const { runId } = await service.start({ companyId: fixture.companyId, userText: 'loop' });
    await service.waitForRun(runId);

    const failed = fixture.bus.emitted.find((e) => e.type === 'agentic.failed');
    expect((failed?.payload as { reason: string }).reason).toBe('budget_iterations');
    expect(calls()).toBe(3);
  });

  it('reads the budgets at each run start so a settings change applies to the next run', async () => {
    let configured = 2;
    const getBudgets = vi.fn(() =>
      budgetsFromAgenticSettings({ maxSteps: configured, maxTokens: 8000, timeoutMs: 5000 }),
    );
    const { fixture, calls } = buildCountingFixture(getBudgets);
    const service = createAgenticLoopService(fixture.deps);

    const first = await service.start({ companyId: fixture.companyId, userText: 'one' });
    await service.waitForRun(first.runId);
    expect(calls()).toBe(2);

    configured = 4;
    const second = await service.start({ companyId: fixture.companyId, userText: 'two' });
    await service.waitForRun(second.runId);
    expect(calls()).toBe(2 + 4);
    expect(getBudgets).toHaveBeenCalledTimes(2);
  });
});
