/**
 * AgenticLoopService — main-process front-door for the `complex_request`
 * path. Resolves the company's `system-agent` pseudo-employee, creates
 * a per-query DM thread on it, wraps the provider into a
 * `LoopCompleteFn`, instantiates the pure `createAgenticLoop` from
 * `@team-x/intelligence`, and runs the ReAct loop in the background.
 *
 * Architectural role:
 *
 *   - Composition root for the agentic loop. The loop itself is pure
 *     (no DB, no Electron, no network). This service wires in the
 *     concrete deps — repos, event bus, orchestrator gate.
 *
 *   - Event-bus emitter. Every step fans out as `agent.step`; terminal
 *     states fire exactly one `agentic.completed` or `agentic.failed`.
 *     Per CLAUDE.md invariant #11, callers invalidate via the bus, not
 *     the IPC return.
 *
 *   - Orchestrator-pause observer. Before every provider completion,
 *     the service awaits `orchestrator.isCompanyPaused === false`. If
 *     a meeting starts mid-run, the NEXT completion call blocks until
 *     the meeting ends — the already-emitted steps persist, and the
 *     loop resumes cleanly. This is the intent from the M31 plan:
 *     "the next providerRouter.runStream call will observe the pause
 *     gate and block".
 *
 *   - Thread persistence. Every step writes a message row so the
 *     thread view can render the full transcript after the palette
 *     closes. Plan / answer steps are authored by the system-agent
 *     (`authorKind: 'employee'`); tool_call / tool_result / error
 *     steps also author as the system-agent with a `[tool_*]` prefix
 *     in the content so the renderer can style them distinctly later.
 *
 * Contract:
 *
 *   start({ companyId, userText }): Promise<{ runId, threadId }>
 *     — synchronous setup (thread + user message + runs row), then
 *       fire-and-forget the loop. Returns before the loop completes.
 *
 *   stop(runId)
 *     — aborts the AbortController for the run; the next loop step
 *       emits `{ kind: 'error', reason: 'canceled' }`, the run
 *       terminates, `agentic.failed` fires.
 *
 *   getRun(runId)
 *     — in-memory snapshot of `AgenticLoopRunState`. Returns `null`
 *       for unknown ids. Callers should treat `steps` as read-only.
 *
 *   waitForRun(runId)
 *     — resolves when the background loop has fully terminated and
 *       `runs.finish` + terminal event have been emitted. Primarily
 *       exists for tests + synchronous callers; production renderers
 *       subscribe to the bus instead.
 *
 * Phase 5 — M31 — T3.
 */

import {
  type AgenticLoop,
  DEFAULT_MAX_ITERATIONS,
  DEFAULT_MAX_STEPS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  type LoopRun,
  type LoopStep,
  createAgenticLoop,
} from '@team-x/intelligence';
import {
  type AgentStepPayload,
  type AgenticCompletedPayload,
  type AgenticFailedPayload,
  type AgenticRunSnapshot,
  SYSTEM_AGENT_ROLE_ID,
  generateTraceId,
} from '@team-x/shared-types';

import { AppClosingError, TurnStoppedError } from '../orchestrator/turn-abort.js';

import {
  LOOP_STATUS_TO_PUBLIC,
  cancelMessage,
  completedPayload,
  failedPayload,
  formatCostUsd,
  projectStepBody,
  stepToMessage,
  truncateSubject,
} from './agentic-loop-steps.js';
import type {
  AgenticLoopBudgets,
  AgenticLoopEmployeeContext,
  AgenticLoopLogger,
  AgenticLoopRunState,
  AgenticLoopRunsRepoFinishInput,
  AgenticLoopService,
  AgenticLoopServiceDeps,
  StartArgs,
  StartResult,
} from './agentic-loop-types.js';
import { askBudgets, waitForModelCall } from './model-call-gate.js';
import { unlessAborted } from './unless-aborted.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

const DEFAULT_THREAD_SUBJECT_PREFIX = 'Copilot: ';

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const MAX_FINISHED_RUNS = 50;

export function createAgenticLoopService(deps: AgenticLoopServiceDeps): AgenticLoopService {
  const now = deps.now ?? Date.now;
  const logger: AgenticLoopLogger = deps.logger ?? {
    warn: (msg: string, err?: unknown) => console.warn(msg, err),
    error: (msg: string, err?: unknown) => console.error(msg, err),
  };
  const threadSubjectPrefix = deps.threadSubjectPrefix ?? DEFAULT_THREAD_SUBJECT_PREFIX;

  interface RegisteredRun {
    state: AgenticLoopRunState;
    controller: AbortController;
    completion: Promise<void>;
  }

  const runs = new Map<string, RegisteredRun>();
  /** Aborted when the app closes. Nothing waits for a run that is not open by then. */
  const closing = new AbortController();

  /** Keeps the latest finished runs for the renderer to read back, and forgets older ones. */
  function forgetOldRuns(): void {
    const finished = [...runs].filter(([, { state }]) => state.endedAt !== null);
    for (const [runId] of finished.slice(0, -MAX_FINISHED_RUNS)) runs.delete(runId);
  }

  function resolveBudgets(): AgenticLoopBudgets {
    if (deps.getBudgets) return deps.getBudgets();
    return {
      // Operator-facing iteration cap — H9 audit 2026-05-07.
      maxIterations: DEFAULT_MAX_ITERATIONS,
      maxSteps: DEFAULT_MAX_STEPS,
      maxTokens: DEFAULT_MAX_TOKENS,
      timeoutMs: DEFAULT_TIMEOUT_MS,
    };
  }

  function finishRun(state: AgenticLoopRunState): void {
    const endedAt = state.endedAt ?? now();
    state.endedAt = endedAt;
    const latencyMs = endedAt - state.startedAt;

    const runStatus: AgenticLoopRunsRepoFinishInput['status'] =
      state.status === 'completed'
        ? 'success'
        : state.status === 'canceled'
          ? 'cancelled'
          : 'error';

    // A call that was stopped or failed made no step, but it is on the bill.
    const bill = state.bill?.() ?? {
      promptTokens: state.promptTokens,
      completionTokens: state.completionTokens,
      costUsd: formatCostUsd(state.costUsd),
    };
    state.promptTokens = bill.promptTokens;
    state.completionTokens = bill.completionTokens;
    state.costUsd = Number(bill.costUsd);

    try {
      deps.runsRepo.finish(state.runId, {
        status: runStatus,
        ...bill,
        latencyMs,
        toolCallsCount: state.toolCallsCount,
        error: state.errorMessage ?? undefined,
      });
    } catch (err) {
      logger.warn('[agentic-loop] runs.finish failed', err);
    }

    // Cancelled runs too: what they used before the stop was billed.
    if (deps.budgetGovernance) {
      void deps.budgetGovernance.recordRunSpend(state.runId).catch((err) => {
        logger.warn('[agentic-loop] budget recordRunSpend failed', err);
      });
    }

    if (state.status === 'completed') {
      try {
        deps.bus.emit<AgenticCompletedPayload>({
          type: 'agentic.completed',
          companyId: state.companyId,
          actorId: state.systemAgentId,
          actorKind: 'employee',
          payload: completedPayload(state),
          traceId: state.traceId,
        });
      } catch (err) {
        logger.warn('[agentic-loop] agentic.completed emit failed', err);
      }
    } else {
      try {
        deps.bus.emit<AgenticFailedPayload>({
          type: 'agentic.failed',
          companyId: state.companyId,
          actorId: state.systemAgentId,
          actorKind: 'employee',
          payload: failedPayload(state),
          traceId: state.traceId,
        });
      } catch (err) {
        logger.warn('[agentic-loop] agentic.failed emit failed', err);
      }
    }
  }

  async function start(args: StartArgs): Promise<StartResult> {
    closing.signal.throwIfAborted();
    // ─── Resolve actor employee (M32 T3) ────────────────────────────────
    // When `employeeId` is provided, look up the actor via the optional
    // `getById` repo method and validate cross-company isolation. When
    // omitted — the M31 default — fall through to the system-agent
    // pseudo-employee. Either path produces an `AgenticLoopEmployeeContext`
    // the loop uses for actor identity AND that the composition-root
    // `buildTools` closure uses to level-gate the write-side registry.
    let actorEmployee: AgenticLoopEmployeeContext;
    if (args.employeeId !== undefined) {
      if (!deps.employeesRepo.getById) {
        throw new Error(
          '[agentic-loop] Explicit employeeId requires employeesRepo.getById; ' +
            'wire it from the composition root or omit employeeId to default to the system-agent.',
        );
      }
      const row = deps.employeesRepo.getById(args.employeeId);
      if (!row) {
        throw new Error(
          `[agentic-loop] No employee "${args.employeeId}" found for company "${args.companyId}".`,
        );
      }
      if (row.companyId !== args.companyId) {
        throw new Error(
          `[agentic-loop] Employee "${args.employeeId}" belongs to company "${row.companyId}", not "${args.companyId}".`,
        );
      }
      actorEmployee = { id: row.id, level: row.level, isSystem: row.isSystem };
    } else {
      const sys = deps.employeesRepo.findSystemByRoleId(args.companyId, SYSTEM_AGENT_ROLE_ID);
      if (!sys) {
        throw new Error(
          `[agentic-loop] No system-agent employee for company "${args.companyId}". Did system-agent-bootstrap run on company creation?`,
        );
      }
      actorEmployee = { id: sys.id, level: 'system', isSystem: true };
    }

    const { companyId } = args;
    const payer = { companyId, employeeId: actorEmployee.id, executionKind: 'agentic' as const };
    await unlessAborted(askBudgets(deps, payer), closing.signal);

    const threadId = deps.threadsRepo.create({
      companyId: args.companyId,
      kind: 'dm',
      subject: `${threadSubjectPrefix}${truncateSubject(args.userText)}`,
      createdBy: deps.humanUserId,
    });

    deps.threadsRepo.addMember({
      threadId,
      memberId: deps.humanUserId,
      memberKind: 'user',
    });
    deps.threadsRepo.addMember({
      threadId,
      memberId: actorEmployee.id,
      memberKind: 'employee',
    });

    const userMessageId = deps.messagesRepo.append({
      threadId,
      authorId: deps.humanUserId,
      authorKind: 'user',
      content: args.userText,
    });

    // H4 (audit 2026-05-07) — generate the trace ID ONCE at run-start.
    // Every event below, every runs.start / runs.finish, and the loop
    // itself carry this same id so a future timeline reconstruction can
    // SELECT * FROM events WHERE trace_id = ? — and JOIN against the
    // runs row written below — to render the entire flow.
    const traceId = generateTraceId();

    try {
      deps.bus.emit({
        type: 'message.persisted',
        companyId: args.companyId,
        actorId: deps.humanUserId,
        actorKind: 'user',
        payload: { threadId, messageId: userMessageId },
        traceId,
      });
    } catch (err) {
      logger.warn('[agentic-loop] message.persisted emit failed', err);
    }

    // Resolve provider BEFORE writing the runs row so the row carries
    // the actual provider/model identity (telemetry depends on this).
    // A resolver error here propagates — no runs row is written.
    // NOTE: `systemAgentId` here is the actor employee id (system-agent
    // by default, any employee under M32 T3 explicit-employeeId callers).
    // The dep field name is preserved for M31 contract stability.
    const resolved = await unlessAborted(
      deps.resolveComplete({ companyId, systemAgentId: actorEmployee.id }),
      closing.signal,
    );
    const { runtimeProfileId = null } = resolved;
    // Finding the provider took a while. Nothing may wait between this and the open run.
    const caller = { ...payer, runtimeProfileId };
    await unlessAborted(askBudgets(deps, caller), closing.signal);
    deps.gate.assertOpen(caller);

    const runId = deps.runsRepo.start({
      employeeId: actorEmployee.id,
      provider: resolved.provider,
      model: resolved.model,
      threadId,
      kind: 'agentic',
      traceId,
      runtimeProfileId,
    });

    const controller = new AbortController();
    const startedAt = now();
    const state: AgenticLoopRunState = {
      runId,
      threadId,
      companyId: args.companyId,
      systemAgentId: actorEmployee.id,
      provider: resolved.provider,
      model: resolved.model,
      startedAt,
      endedAt: null,
      status: 'running',
      answer: null,
      errorReason: null,
      errorMessage: null,
      steps: [],
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      ...(resolved.bill ? { bill: resolved.bill } : {}),
      toolCallsCount: 0,
      traceId,
    };
    // One call can reach the line where a person has to approve the next. A call that still
    // runs has only an estimate: too high, it could pause the workspace this run waits for.
    deps.budgetGovernance?.trackRun(runId, () => state.costUsd);

    const budgets = resolveBudgets();

    const tools = deps.buildTools({
      companyId: args.companyId,
      signal: controller.signal,
      employee: actorEmployee,
    });

    const loop: AgenticLoop = createAgenticLoop({
      complete: resolved.complete,
      // Before every provider call, not just the first: a pause holds a running loop too.
      waitForTurn: async (signal) => {
        try {
          await waitForModelCall(deps, caller, signal);
        } catch (err) {
          // The app closes the calls to models before it gets to the runs.
          if (err instanceof AppClosingError) controller.abort(err);
          throw err;
        }
      },
      tools,
      model: resolved.model,
      // Optional in `AgenticLoopBudgets` (callers may pass legacy 3-field
      // budgets); the loop also defaults internally to DEFAULT_MAX_ITERATIONS
      // if undefined. Audit 2026-05-07 H9.
      maxIterations: budgets.maxIterations,
      maxSteps: budgets.maxSteps,
      maxTokens: budgets.maxTokens,
      timeoutMs: budgets.timeoutMs,
      now,
      // H4 — propagate the orchestrator-generated trace into the loop so
      // LoopRun.traceId echoes back. Lets us pin the loop's perspective
      // of the trace in tests independently of the runs/events writes.
      traceId,
    });

    const onStep = (step: LoopStep): void => {
      state.steps.push(step);
      state.promptTokens += step.telemetry.tokensIn;
      state.completionTokens += step.telemetry.tokensOut;
      state.costUsd += step.telemetry.costUsd;
      if (step.kind === 'tool_call') {
        state.toolCallsCount += 1;
      }

      const msg = stepToMessage(step);
      try {
        deps.messagesRepo.append({
          threadId,
          authorId: actorEmployee.id,
          authorKind: 'employee',
          content: msg.content,
          toolCalls: msg.toolCalls,
        });
      } catch (err) {
        logger.warn('[agentic-loop] step message persistence failed', err);
      }

      const body = projectStepBody(step);
      try {
        deps.bus.emit<AgentStepPayload>({
          type: 'agent.step',
          companyId: args.companyId,
          actorId: actorEmployee.id,
          actorKind: 'employee',
          payload: {
            runId,
            threadId,
            stepIndex: step.stepIndex,
            kind: body.kind,
            data: body.data,
            tokensIn: step.telemetry.tokensIn,
            tokensOut: step.telemetry.tokensOut,
            costUsd: step.telemetry.costUsd,
            provider: step.telemetry.provider,
            model: step.telemetry.model,
          },
          traceId,
        });
      } catch (err) {
        logger.warn('[agentic-loop] agent.step emit failed', err);
      }
    };

    const completion = (async (): Promise<void> => {
      let loopRun: LoopRun;
      try {
        loopRun = await loop.run(args.userText, {
          onStep,
          signal: controller.signal,
        });
      } catch (err) {
        // The loop is defensive and does not throw under normal failure
        // modes — it terminates cleanly with an `error` step. Reaching
        // this catch indicates a bug or unexpected infra error; surface
        // it as a `failed` run with `provider_error` so the UX has a
        // reason to display. If the user called stop() the abort path
        // still takes precedence (same coercion as the normal return
        // path below).
        if (controller.signal.aborted) {
          state.status = 'canceled';
          state.errorReason = 'canceled';
          state.errorMessage = cancelMessage(controller.signal);
        } else {
          logger.error('[agentic-loop] loop.run threw (unexpected)', err);
          state.status = 'failed';
          state.errorReason = 'provider_error';
          state.errorMessage = err instanceof Error ? err.message : String(err);
        }
        state.endedAt = now();
        finishRun(state);
        return;
      }

      state.status = LOOP_STATUS_TO_PUBLIC[loopRun.status];
      state.answer = loopRun.answer ?? null;
      const last = loopRun.steps[loopRun.steps.length - 1];
      if (last && last.kind === 'error') {
        state.errorReason = last.reason;
        state.errorMessage = last.message;
      }
      // Coerce to 'canceled' when the user called stop(). The loop
      // may surface an abort as tool_threw / tool_timeout /
      // provider_error depending on which layer was mid-flight when
      // the abort fired; the public contract for stop() is always
      // 'canceled'. A natural 'completed' run is respected even if
      // stop() fired too late — that race goes to the runner.
      if (controller.signal.aborted && state.status !== 'completed') {
        state.status = 'canceled';
        state.errorReason = 'canceled';
        if (state.errorMessage === null) {
          state.errorMessage = cancelMessage(controller.signal);
        }
      }
      state.endedAt = now();
      finishRun(state);
    })();

    // Drop the unhandled-rejection risk on the floor defensively; the
    // completion IIFE already swallows via its inner try/catch.
    completion.catch((err) => {
      logger.error('[agentic-loop] background completion rejected (unreachable)', err);
    });

    runs.set(runId, { state, controller, completion });
    forgetOldRuns();

    return { runId, threadId };
  }

  function stop(runId: string): void {
    const entry = runs.get(runId);
    if (!entry) return;
    if (entry.state.endedAt !== null) return;
    entry.controller.abort(new TurnStoppedError());
  }

  async function stopAll(): Promise<void> {
    closing.abort(new AppClosingError());
    const open = [...runs.values()].filter(({ state }) => state.endedAt === null);
    for (const { controller } of open) controller.abort(new AppClosingError());
    await Promise.all(open.map(({ completion }) => completion));
  }

  function getRun(runId: string): AgenticLoopRunState | null {
    const entry = runs.get(runId);
    if (!entry) return null;
    return { ...entry.state, steps: entry.state.steps.slice() };
  }

  /**
   * Phase 5 — M32 T0 / F1. Pure projection of an in-memory run onto the
   * wire shapes the bus emits. Keeps byte-for-byte parity with `onStep`
   * (lines ~614–640 in this file) and `finishRun` so merging the backfill
   * with the live stream in the renderer is lossless.
   *
   * Kept intentionally separate from `getRun` — that returns the full
   * service-internal `AgenticLoopRunState` (including `LoopStep[]` which
   * is not JSON-safe over IPC). `getRunSnapshot` returns the public,
   * renderer-consumable projection.
   */
  function getRunSnapshot(runId: string): AgenticRunSnapshot | null {
    const entry = runs.get(runId);
    if (!entry) return null;
    const { state } = entry;

    const steps: AgentStepPayload[] = state.steps.map((step) => {
      const body = projectStepBody(step);
      return {
        runId: state.runId,
        threadId: state.threadId,
        stepIndex: step.stepIndex,
        kind: body.kind,
        data: body.data,
        tokensIn: step.telemetry.tokensIn,
        tokensOut: step.telemetry.tokensOut,
        costUsd: step.telemetry.costUsd,
        provider: step.telemetry.provider,
        model: step.telemetry.model,
      };
    });

    let terminal: AgenticRunSnapshot['terminal'] = null;
    if (state.endedAt !== null) {
      if (state.status === 'completed') {
        terminal = { kind: 'completed', payload: completedPayload(state) };
      } else if (state.status !== 'running') {
        terminal = { kind: 'failed', payload: failedPayload(state) };
      }
    }

    return {
      runId: state.runId,
      threadId: state.threadId,
      steps,
      terminal,
    };
  }

  async function waitForRun(runId: string): Promise<void> {
    const entry = runs.get(runId);
    if (!entry) return;
    await entry.completion;
  }

  return { start, stop, stopAll, getRun, getRunSnapshot, waitForRun };
}
