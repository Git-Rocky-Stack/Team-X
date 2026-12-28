/**
 * runAgent — orchestrate one full agent turn end-to-end.
 *
 * This is the smallest unit the work queue dispatches. Given a system
 * prompt, a chat history, and a provider stream factory, it:
 *
 *   1. Opens a runs row (status='running') for telemetry.
 *   2. Appends an empty assistant message to the thread so the renderer
 *      has a stable id to attach streaming tokens to.
 *   3. Emits `work.started` so dashboards know which provider/model is
 *      handling this turn.
 *   4. Drains the provider stream:
 *        - Each `delta` chunk → append to a local buffer, overwrite the
 *          message row content via `messages.updateContent`, emit a
 *          `token.delta` event so the renderer can grow the bubble in
 *          real time.
 *        - The terminal `done` chunk carries usage (prompt + completion
 *          tokens). We capture both for the runs row and the
 *          work.completed event.
 *   5. Closes the runs row with success + latency + cost.
 *   6. Emits `work.completed` carrying the final telemetry.
 *
 * On any error from the provider stream:
 *   - The runs row is closed with status='error' and the error string.
 *   - A `work.failed` event is emitted.
 *   - The error is re-thrown so the work-queue's enqueue Promise rejects
 *     and callers can react (retry, surface, etc.).
 *
 * Architectural intent:
 *
 * runAgent is intentionally a *function*, not a class. It owns no state
 * across calls, takes everything it needs as injected dependencies, and
 * is composable inside the work queue. The orchestrator facade in T31
 * is what wires the real DB, real bus, real provider router, and
 * scheduling — runAgent stays a pure step that's trivially testable
 * with a fake provider.
 *
 * No disk I/O, no role-pack loading, no template rendering inside this
 * function. The system prompt arrives pre-rendered. Loading and
 * rendering live one layer up so swapping a role mid-conversation is a
 * matter of re-running the renderer rather than passing a different
 * argument to a deeply-nested helper.
 *
 * The `runs.costUsd` column is a decimal STRING (see schema.ts comment).
 * The injected `calcCost` returns a string so this function never
 * touches `Number → String` formatting and never risks float drift on
 * sub-cent values.
 */

import type { ProviderStreamFn, StreamChunk, StreamMessage } from '@team-x/provider-router';
import { streamAgent } from '@team-x/provider-router';
import type {
  TokenDeltaPayload,
  ToolCalledPayload,
  WorkCompletedPayload,
  WorkFailedPayload,
  WorkStartedPayload,
} from '@team-x/shared-types';
import { STOPPED_BY_PERSON_ERROR, generateTraceId } from '@team-x/shared-types';

import type { AppendMessageInput } from '../db/repos/messages.js';
import type { FinishRunInput, StartRunInput } from '../db/repos/runs.js';
import { MayStillRunError, withWarning } from '../services/kill-process-tree.js';
import { PrivacyTierViolationError } from '../services/privacy-guard.js';

import type { EventBus } from './event-bus.js';
import {
  MAX_PROVIDER_ATTEMPTS,
  PROVIDER_CONNECTION_DROPPED_MESSAGE,
  getProviderRetryBackoffMs,
  isTransientFetchFailure,
} from './transient-errors.js';
import { AppClosingError } from './turn-abort.js';
import { type CostCalculator, type TurnBill, createCallMeter } from './turn-bill.js';
import {
  type CompletedToolResult,
  composeInterruptedReply,
  composeReply,
  describeTimeUp,
  describeToolsUsed,
} from './turn-replies.js';

/**
 * Minimal structural shape runAgent needs from the messages repo. The
 * real `createMessagesRepo` is generic over the SQLite driver — we hand
 * roll the interface to keep this module decoupled from drizzle types
 * AND to make fakes trivial.
 */
export interface MessagesRepoLike {
  append(input: AppendMessageInput): string;
  updateContent(id: string, content: string): void;
}

export interface RunsRepoLike {
  start(input: StartRunInput): string;
  finish(id: string, input: FinishRunInput): void;
}

export interface RunAgentDeps {
  bus: EventBus;
  messages: MessagesRepoLike;
  runs: RunsRepoLike;
  budgetGovernance?: {
    recordRunSpend(runId: string): Promise<void>;
  };
  calcCost: CostCalculator;
  /** Stores all that `work` writes, or, when it throws, nothing of it. */
  runInTransaction?: <T>(work: () => T) => T;
  /**
   * Optional clock injection for deterministic latency measurement
   * inside tests. Defaults to `Date.now`.
   */
  now?: () => number;
}

export interface RunAgentInput {
  companyId: string;
  threadId: string;
  employeeId: string;
  /** The message that the reply goes below. Without one it goes last. */
  parentId?: string;
  /**
   * Pre-rendered system prompt. Template variables (`{{company.name}}`,
   * etc.) are already substituted before this function sees them. The
   * orchestrator facade in T31 owns the render step.
   */
  system: string;
  /**
   * Chat history sent to the provider. The new assistant turn is NOT in
   * this list — runAgent creates it via `messages.append` and streams
   * into it via `messages.updateContent`.
   */
  messages: StreamMessage[];
  /**
   * Provider stream factory — fake in tests, real (anthropic / ollama /
   * etc.) in production.
   */
  provider: ProviderStreamFn;
  /** Provider id for telemetry — e.g. "anthropic", "ollama-local". */
  providerName: string;
  /** Model id for telemetry + cost lookup — e.g. "claude-sonnet-4-6". */
  model: string;
  /**
   * AI SDK tools (pre-built via `buildProviderTools`). When present,
   * the provider adapter passes them to `streamText({ tools })` and
   * the model can invoke them during the turn. Tool execution happens
   * inside the `execute` callbacks which the caller wires to McpHost.
   */
  tools?: Record<string, unknown>;
  /** Max reasoning steps with tool use. Defaults to 1 (no tool loop). */
  maxSteps?: number;
  /** Ticket currently represented by this thread, when the turn is ticket-scoped. */
  currentTicketId?: string | null;
  /** The runtime profile and the ticket that pay for the run, as far as there are any. */
  runtimeProfileId?: string | null;
  payingTicketId?: string | null;
  /**
   * Called while the run is being stored. What it writes is stored together
   * with the run, and when it throws there is no run. The orchestrator takes
   * the turn out of its queue here.
   */
  onRunCreated?: () => void;
  /**
   * Called with the `runId` once the run is stored, before the provider is
   * called. The orchestrator uses this to thread the runId into tool execute
   * callbacks that were built before `runAgent` was invoked.
   */
  onRunOpened?: (runId: string) => void;
  /** Called once the run row is closed, before the event that says so. */
  onRunClosed?: () => void;
  /** Called when the person stopped it before it said or did anything. */
  onStoppedUnanswered?: () => void;
  /**
   * Ends the programs that the tools of this turn still have running. The turn
   * is over when they are. Resolves to a warning when some may have survived.
   */
  endPrograms?: () => Promise<string | null>;
  /** Optional cancellation signal for user-triggered stop / shutdown flows. */
  signal?: AbortSignal;
  /**
   * Wall-clock cap for one turn. Defaults to 120s so a wedged provider
   * cannot leave the chat UI spinning forever.
   */
  timeoutMs?: number;
  /**
   * Abort when the provider goes silent for too long after it has begun
   * streaming. Defaults to 45s and resets on every stream event. It rests
   * while a tool is at work, as the provider then has nothing to send. The
   * pre-first-token window is guarded by `timeoutMs`, because local model
   * cold starts can be legitimately quiet for longer than the idle window.
   */
  idleTimeoutMs?: number;
}

export interface RunAgentResult {
  runId: string;
  messageId: string;
  /** Fresh (non-cached) input tokens — `usage.input_tokens` upstream. */
  promptTokens: number;
  completionTokens: number;
  /** Cache-read tokens (Anthropic prompt caching). Zero if unsupported. */
  cacheReadTokens: number;
  /** Cache-write tokens (Anthropic prompt caching). Zero if unsupported. */
  cacheWriteTokens: number;
  latencyMs: number;
  costUsd: string;
  /**
   * W3C-format trace ID minted at run start. Always present on success
   * results. Lets the IPC handler thread it to logs / canary metrics
   * without re-reading the runs row. Audit 2026-05-07 H4.
   */
  traceId: string;
}

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException) {
    return err.name === 'AbortError';
  }
  if (err instanceof Error) {
    return err.name === 'AbortError' || /aborted|canceled/i.test(err.message);
  }
  return false;
}

const DEFAULT_RUN_TIMEOUT_MS = 120_000;
const DEFAULT_RUN_IDLE_TIMEOUT_MS = 45_000;
const PROVIDER_TIMED_OUT_MESSAGE = 'provider timed out before completing reply';
const PROVIDER_STALLED_MESSAGE = 'provider stream stalled before completing reply';

type ToolAtWork = Pick<Extract<StreamChunk, { kind: 'tool-call' }>, 'toolCallId' | 'toolName'>;

/**
 * The tools that are still at work after this chunk. A request is over only once all of its tools
 * are, so its end also counts for a call that never got a result.
 */
function toolsAfter(chunk: StreamChunk, atWork: readonly ToolAtWork[]): readonly ToolAtWork[] {
  switch (chunk.kind) {
    case 'tool-call':
      return [...atWork, chunk];
    case 'tool-result': {
      // One call for each result: a model can give two calls the same id.
      const ended = atWork.findIndex(({ toolCallId }) => toolCallId === chunk.toolCallId);
      return atWork.filter((_, index) => index !== ended);
    }
    case 'request':
      return [];
    default:
      return atWork;
  }
}

function normalizeTimeoutMs(value: number | undefined, fallback: number): number {
  if (!Number.isFinite(value) || value === undefined) return fallback;
  return Math.max(1, Math.round(value));
}

/** Waits before the next attempt. A stop ends the wait. */
async function waitUnlessAborted(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

export async function runAgent(deps: RunAgentDeps, input: RunAgentInput): Promise<RunAgentResult> {
  const now = deps.now ?? Date.now;
  const timeoutMs = normalizeTimeoutMs(input.timeoutMs, DEFAULT_RUN_TIMEOUT_MS);
  const idleTimeoutMs = normalizeTimeoutMs(
    input.idleTimeoutMs,
    Math.min(DEFAULT_RUN_IDLE_TIMEOUT_MS, timeoutMs),
  );

  // 1. Open the run row first. If telemetry persistence fails the
  //    caller learns about it before any provider call burns tokens.
  //
  // H4 (audit 2026-05-07): mint a single traceId for this turn and
  // thread it onto runs.start AND every event emitted below. This is
  // what the dashboard's reconstruction query relies on:
  //     SELECT * FROM events WHERE trace_id = ?
  // joined against the runs row written here.
  const traceId = generateTraceId();
  const { runInTransaction = (work) => work() } = deps;
  const { runId, messageId } = runInTransaction(() => {
    const startedRunId = deps.runs.start({
      employeeId: input.employeeId,
      provider: input.providerName,
      model: input.model,
      threadId: input.threadId,
      traceId,
      runtimeProfileId: input.runtimeProfileId,
      ticketId: input.payingTicketId,
    });
    input.onRunCreated?.();
    // 2. Append the empty assistant message. Authored by the employee
    //    (not 'system' or 'user') — see entities.ts AuthorKind narrow.
    const replyId = deps.messages.append({
      threadId: input.threadId,
      authorId: input.employeeId,
      authorKind: 'employee',
      content: '',
      parentId: input.parentId,
    });
    return { runId: startedRunId, messageId: replyId };
  });
  input.onRunOpened?.(runId);

  // 3. Announce the work-in-progress on the bus. The forwarder
  //    subscriber (T36) will hand this to the renderer for the
  //    "thinking" status pill.
  const startedPayload: WorkStartedPayload = {
    threadId: input.threadId,
    employeeId: input.employeeId,
    provider: input.providerName,
    model: input.model,
  };
  deps.bus.emit<WorkStartedPayload>({
    type: 'work.started',
    companyId: input.companyId,
    actorId: 'orchestrator',
    actorKind: 'orchestrator',
    payload: startedPayload,
    traceId,
  });

  const startTime = now();
  let buffer = '';
  const meter = createCallMeter(
    { calcCost: deps.calcCost, provider: input.providerName, model: input.model },
    input,
  );
  const wasSent = input.signal?.aborted !== true;
  let isDone = false;
  let cutShort = false;
  let toolCallsCount = 0;
  let lengthAfterLastTool = 0;
  const toolResults: CompletedToolResult[] = [];
  let toolsAtWork: readonly ToolAtWork[] = [];

  // ---------------------------------------------------------------------
  // H11 (audit 2026-05-07) — batched streaming-delta DB writes.
  //
  // Pre-H11: every provider delta chunk fired one
  // `deps.messages.updateContent(messageId, buffer)` UPDATE on the
  // SQLite `messages` table. For a 500-token response that's 500
  // UPDATEs, each grabbing the WAL lock and serializing against any
  // other DB op in flight (event bus inserts, ticket reads, vault
  // FTS — they all fight for the writer lock under WAL). The audit
  // flagged this as "lock churn at concurrency"; it's also a wall-clock
  // cost on slower disks (every UPDATE fsyncs the WAL frame).
  //
  // Post-H11: a hybrid OR-batched flusher keeps the buffer in memory
  // and writes to the DB only when EITHER:
  //   - At least `BATCH_FLUSH_MIN_CHARS` characters have accumulated
  //     since the last flush (size-triggered), OR
  //   - At least `BATCH_FLUSH_INTERVAL_MS` ms have elapsed since the
  //     last flush (time-triggered).
  // Whichever fires first wins. Slow streams flush mostly on the timer;
  // fast streams flush mostly on the char count. Either way, the DB
  // lag behind the live stream is bounded.
  //
  // The `token.delta` event still fires on EVERY chunk — the renderer's
  // typing animation is unaffected. Only DB writes are batched. The
  // `finally` block at the bottom of each retry attempt force-flushes
  // any pending tail so success/error/cancel/timeout paths all see
  // a fully-persisted buffer when they finalize the run row.
  //
  // Defaults: 64 chars (~16 tokens at 4-char/token avg) and 100 ms.
  // For a typical Anthropic stream at ~320 chars/sec this gives a
  // ~10 writes/sec flush rate (vs ~80/sec pre-H11), an 8x reduction
  // without any user-visible latency cost.
  // ---------------------------------------------------------------------
  const BATCH_FLUSH_MIN_CHARS = 64;
  const BATCH_FLUSH_INTERVAL_MS = 100;
  let lastFlushedLength = 0;
  let lastFlushAt = startTime;

  const maybeFlushBuffer = (force: boolean): void => {
    const pending = buffer.length - lastFlushedLength;
    if (pending <= 0) return;

    if (!force) {
      const sinceFlush = now() - lastFlushAt;
      if (pending < BATCH_FLUSH_MIN_CHARS && sinceFlush < BATCH_FLUSH_INTERVAL_MS) {
        return;
      }
    }

    deps.messages.updateContent(messageId, buffer);
    lastFlushedLength = buffer.length;
    lastFlushAt = now();
  };

  // Retry-loop result. `lastErr === null` means the stream drained
  // successfully on at least one attempt; `lastErr !== null` means we
  // exhausted retries (or hit a non-retryable failure on attempt 1).
  let lastErr: unknown = null;
  let lastAbortKind: 'external' | 'timeout' | 'idle-timeout' | null = null;
  // Tracks whether ANY attempt has yielded at least one chunk. Once
  // true, retry is permanently disabled: re-running the stream would
  // duplicate streamed output to the renderer's open message bubble.
  let chunkSeen = false;

  // 4. Drain the provider stream — with one transparent retry on
  //    pre-stream transient failures (e.g. stale undici keepalive
  //    socket against Ollama's local→cloud proxy). The retry only
  //    fires when no chunks have been received yet, the error is a
  //    recognised transient flake, and the user has not aborted.
  for (let attempt = 0; attempt < MAX_PROVIDER_ATTEMPTS; attempt++) {
    let abortKind: 'external' | 'timeout' | 'idle-timeout' | null = null;
    const streamController = new AbortController();

    const abortWithKind = (kind: 'external' | 'timeout' | 'idle-timeout') => {
      if (streamController.signal.aborted) return;
      abortKind = kind;
      streamController.abort(kind === 'external' ? input.signal?.reason : undefined);
    };

    const externalAbortListener = () => {
      abortWithKind('external');
    };
    if (input.signal) {
      if (input.signal.aborted) {
        abortWithKind('external');
      } else {
        input.signal.addEventListener('abort', externalAbortListener, { once: true });
      }
    }

    let totalTimer: ReturnType<typeof setTimeout> | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const clearTimers = () => {
      if (totalTimer !== null) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };
    const resetIdleTimer = () => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (toolsAtWork.length > 0) return;
      idleTimer = setTimeout(() => {
        abortWithKind('idle-timeout');
      }, idleTimeoutMs);
    };

    totalTimer = setTimeout(() => {
      abortWithKind('timeout');
    }, timeoutMs);

    try {
      // streamAgent normalizes the underlying adapter into the
      // StreamChunk union so this loop is the same for every provider.
      for await (const chunk of streamAgent({
        providerFactory: input.provider,
        system: input.system,
        messages: input.messages,
        tools: input.tools,
        maxSteps: input.maxSteps,
        signal: streamController.signal,
        runId,
        threadId: input.threadId,
        companyId: input.companyId,
        employeeId: input.employeeId,
        currentTicketId: input.currentTicketId ?? null,
      })) {
        chunkSeen = true;
        toolsAtWork = toolsAfter(chunk, toolsAtWork);
        resetIdleTimer();
        meter.add(chunk);
        if (chunk.kind === 'delta') {
          buffer += chunk.delta;
          // H11 (audit 2026-05-07) — batched DB write, NOT per-chunk.
          // Renderer still gets the full delta via the `token.delta`
          // event below; only the SQLite UPDATE is throttled.
          maybeFlushBuffer(false);

          const deltaPayload: TokenDeltaPayload = {
            threadId: input.threadId,
            messageId,
            offset: buffer.length - chunk.delta.length,
            delta: chunk.delta,
          };
          deps.bus.emit<TokenDeltaPayload>({
            type: 'token.delta',
            companyId: input.companyId,
            actorId: input.employeeId,
            actorKind: 'employee',
            payload: deltaPayload,
            traceId,
          });
        } else if (chunk.kind === 'tool-call') {
          toolCallsCount++;
          const toolCalledPayload: ToolCalledPayload = {
            threadId: input.threadId,
            messageId,
            toolCallId: chunk.toolCallId,
            toolName: chunk.toolName,
          };
          deps.bus.emit<ToolCalledPayload>({
            type: 'tool.called',
            companyId: input.companyId,
            actorId: input.employeeId,
            actorKind: 'employee',
            payload: toolCalledPayload,
            traceId,
          });
        } else if (chunk.kind === 'tool-result') {
          toolResults.push({
            toolCallId: chunk.toolCallId,
            toolName: chunk.toolName,
            result: chunk.result,
          });
          lengthAfterLastTool = buffer.length;
        } else if (chunk.kind === 'done') {
          isDone = true;
          cutShort = chunk.cutShort === true;
        }
      }
      // Stream drained without throwing — clear any prior attempt's
      // captured error and break out of the retry loop.
      lastErr = null;
      lastAbortKind = null;
      break;
    } catch (err) {
      lastErr = err;
      lastAbortKind = abortKind;

      const isAborted = abortKind !== null || input.signal?.aborted === true || isAbortError(err);
      const canRetry =
        !isAborted &&
        !chunkSeen &&
        attempt < MAX_PROVIDER_ATTEMPTS - 1 &&
        isTransientFetchFailure(err);

      if (canRetry) {
        // The `finally` below clears timers and removes the abort
        // listener; a fresh AbortController + listener pair is set up
        // at the top of the next iteration.
        //
        // H5 (audit 2026-05-07): backoff duration is now error-aware.
        // Network-layer flakes use the fixed 200 ms (PROVIDER_RETRY_BACKOFF_MS);
        // HTTP 429 uses Retry-After when present, exponential
        // backoff (1s, 2s, 4s, … capped at 30s) otherwise.
        const backoffMs = getProviderRetryBackoffMs(err, attempt);
        await waitUnlessAborted(backoffMs, input.signal);
        if (!input.signal?.aborted) continue;
        // Stopped before there was another attempt, and the last one was turned away.
        lastErr = input.signal.reason;
      }
      break;
      // ESLint's no-unreachable CFG mis-flags this load-bearing `finally` as
      // unreachable because BOTH the try block (ends in `break`) and the catch
      // block (ends in `continue`/`break`) complete via an unconditional jump.
      // The finally still runs on every path — it force-flushes the stream
      // buffer and clears the timers/abort listener — so the block is reachable.
      // Confirmed false positive; suppress only this line.
      // eslint-disable-next-line no-unreachable
    } finally {
      // H11 (audit 2026-05-07) — force-flush any pending streamed text
      // before this attempt exits. Covers every terminal path on this
      // attempt: successful drain → break, retryable error → continue
      // (next attempt only fires when no chunks streamed, so buffer is
      // empty), non-retryable error → break to error finalize, abort →
      // break to error finalize. Without this, the last 0-100ms of
      // streamed content would be missing from `messages` content even
      // though the renderer's optimistic state showed it.
      maybeFlushBuffer(true);
      clearTimers();
      if (input.signal) {
        input.signal.removeEventListener('abort', externalAbortListener);
      }
    }
  }

  // The reply breaks off at once when a turn is stopped, but its tools take a moment to end.
  let survivorWarning = (await input.endPrograms?.()) ?? null;
  if (lastErr instanceof MayStillRunError) {
    survivorWarning = lastErr.warning;
    lastErr = lastErr.cause ?? lastErr;
  }

  const latencyMs = Math.max(0, now() - startTime);
  /** Closes the run row with what the turn cost, however it ended. */
  const closeRun = (status: FinishRunInput['status'], error?: string): TurnBill => {
    const bill = meter.bill({ wasStopped: wasSent && lastAbortKind !== null });
    deps.runs.finish(runId, {
      status,
      ...bill,
      latencyMs,
      toolCallsCount,
      ...(error === undefined ? {} : { error }),
    });
    input.onRunClosed?.();
    void deps.budgetGovernance?.recordRunSpend(runId).catch((err) => {
      console.warn('[runAgent] budget recordRunSpend failed:', err);
    });
    return bill;
  };

  const reportFailure = (status: 'error' | 'cancelled', reason: string): void => {
    const message = survivorWarning ? withWarning(reason, survivorWarning) : reason;
    closeRun(status, message);
    deps.bus.emit<WorkFailedPayload>({
      type: 'work.failed',
      companyId: input.companyId,
      actorId: 'orchestrator',
      actorKind: 'orchestrator',
      payload: {
        threadId: input.threadId,
        employeeId: input.employeeId,
        messageId,
        error: message,
        ...(status === 'cancelled' ? { stopped: true } : {}),
      },
      traceId,
    });
  };

  if (lastErr !== null) {
    const timedOut = lastAbortKind === 'timeout' || lastAbortKind === 'idle-timeout';
    const aborted =
      lastAbortKind === 'external' ||
      (!timedOut && (input.signal?.aborted === true || isAbortError(lastErr)));

    if (timedOut) {
      const stalled = lastAbortKind === 'idle-timeout';
      const names = toolsAtWork.map(({ toolName }) => toolName);
      const isToolTime = !stalled && names.length > 0;
      const providerMessage = stalled ? PROVIDER_STALLED_MESSAGE : PROVIDER_TIMED_OUT_MESSAGE;
      const message = isToolTime ? describeTimeUp(names) : providerMessage;
      const providerCause = stalled ? 'stalled' : 'timed out';
      deps.messages.updateContent(
        messageId,
        composeInterruptedReply(buffer, isToolTime ? { toolsAtWork: names } : providerCause),
      );
      reportFailure('error', message);
      throw new Error(message);
    }
    if (aborted) {
      const closing = input.signal?.reason instanceof AppClosingError ? input.signal.reason : null;
      if (closing) {
        deps.messages.updateContent(messageId, composeInterruptedReply(buffer, 'app closed'));
      }
      reportFailure('cancelled', closing?.message ?? STOPPED_BY_PERSON_ERROR);
      if (!closing && buffer.trim().length === 0 && toolCallsCount === 0) {
        input.onStoppedUnanswered?.();
      }
      throw closing ?? lastErr;
    }
    if (!chunkSeen && isTransientFetchFailure(lastErr)) {
      reportFailure('error', PROVIDER_CONNECTION_DROPPED_MESSAGE);
      throw new Error(PROVIDER_CONNECTION_DROPPED_MESSAGE, { cause: lastErr });
    }
    const reason = lastErr instanceof Error ? lastErr.message : String(lastErr);
    // The limit can be lowered in the middle of a turn. What its tools did by then stays done.
    const done =
      lastErr instanceof PrivacyTierViolationError ? describeToolsUsed(toolResults) : null;
    reportFailure('error', done ? `${reason} ${done}` : reason);
    throw lastErr;
  }

  // A provider that closes the stream without a `done` chunk broke its contract.
  if (!isDone) {
    const message = 'provider stream ended without a usage record';
    reportFailure('error', message);
    throw new Error(message);
  }

  const reply = composeReply({
    text: buffer,
    textAfterTools: buffer.slice(lengthAfterLastTool),
    toolResults,
    toolCallsCount,
    cutShort,
  });
  if (reply.content !== buffer) deps.messages.updateContent(messageId, reply.content);
  if (reply.error !== null) {
    reportFailure('error', reply.error);
    throw new Error(reply.error);
  }

  const bill = closeRun('success');
  // The event carries the cost as a number; the run row keeps the exact string.
  deps.bus.emit<WorkCompletedPayload>({
    type: 'work.completed',
    companyId: input.companyId,
    actorId: 'orchestrator',
    actorKind: 'orchestrator',
    payload: {
      threadId: input.threadId,
      employeeId: input.employeeId,
      messageId,
      promptTokens: bill.promptTokens,
      completionTokens: bill.completionTokens,
      latencyMs,
      costUsd: Number(bill.costUsd),
    },
    traceId,
  });

  return {
    runId,
    messageId,
    promptTokens: bill.promptTokens,
    completionTokens: bill.completionTokens,
    cacheReadTokens: bill.cacheReadTokens ?? 0,
    cacheWriteTokens: bill.cacheWriteTokens ?? 0,
    latencyMs,
    costUsd: bill.costUsd,
    traceId,
  };
}
