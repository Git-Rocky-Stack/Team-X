/**
 * The orchestrator: decides which employee works when.
 *
 * Turns wait in one queue. A turn starts when its conversation is free, its
 * workspace is neither paused nor archived, its budgets allow it, and both the
 * app and its provider have a free slot. Only this module knows all of that, so
 * the queue lives here. What a turn does is in `run-turn.ts`, what a conversation
 * keeps between turns in `thread-memory.ts`, and the contract in `contracts.ts`.
 *
 * Three rules to keep:
 *   - Everything about a turn is looked up when it starts, not when it is
 *     queued, so a turn that waited sees the world as it is then.
 *   - `shutdown` refuses new turns before it waits for the running ones.
 *   - A queued turn is also a row, until it starts or is given up. What the app
 *     closes on keeps its row, and the next start queues it again
 *     (`boot/queued-turns.ts`). A meeting's turn has none: a meeting ends.
 */

import type { PauseReason, WorkHoldReason, WorkQueuedPayload } from '@team-x/shared-types';

import { findStaff } from '../services/staff.js';

import type { EnqueueAgentReplyFn } from './built-in-tools.js';
import { createColleagueAssignment } from './colleague-assignment.js';
import { createCompanyPauses } from './company-pauses.js';
import type {
  BuildOrchestratorOptions,
  EnqueueAgentReplyArgs,
  EnqueueChatArgs,
  MeetingTurnArgs,
  Orchestrator,
  ResolvedProvider,
  UpdateConcurrencyArgs,
} from './contracts.js';
import { DROPPED_BY_ARCHIVE_MESSAGE, describeHold, describePause } from './held-turns.js';
import { type TurnTask, createTurnRunner } from './run-turn.js';
import { createThreadMemory } from './thread-memory.js';
import { AppClosingError } from './turn-abort.js';
import { latestResumeOrigin } from './turn-context.js';
import { markWorkFailureReported } from './work-failure-reports.js';

export type * from './contracts.js';

interface PendingTask extends TurnTask {
  /** What the turn waits for, once that was announced. */
  heldFor?: WorkHoldReason;
  resolve: () => void;
  reject: (reason: unknown) => void;
}

const SHUTDOWN_GRACE_MS = 3_000;
/** An aborted turn only has to write its last rows. */
const SHUTDOWN_ABORT_WAIT_MS = 5_000;

/** Whether `work` settled within `ms`. */
async function settlesWithin(work: Promise<void>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([work.then(() => true as const), timeUp]);
  } finally {
    clearTimeout(timer);
  }
}

function normalizePositiveInt(value: number, fallback = 1): number {
  if (!Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  return rounded < 1 ? 1 : rounded;
}

function normalizeProviderCaps(
  providerCaps: Record<string, number> | undefined,
): Record<string, number> {
  if (!providerCaps) return {};
  const normalized: Record<string, number> = {};
  for (const [kind, cap] of Object.entries(providerCaps)) {
    normalized[kind] = normalizePositiveInt(cap, 1);
  }
  return normalized;
}

export function buildOrchestrator(opts: BuildOrchestratorOptions): Orchestrator {
  const {
    bus,
    messagesRepo,
    budgetGovernance,
    employeesRepo,
    companiesRepo,
    threadsRepo,
    turnRequestsRepo,
    resolveProvider,
    runCheckpointService,
    slots,
    providerCaps,
    shutdownGraceMs = SHUTDOWN_GRACE_MS,
  } = opts;

  let currentSlots = normalizePositiveInt(slots, 1);
  let currentProviderCaps = normalizeProviderCaps(providerCaps);
  let paused = false;
  let dispatching = false;
  let dispatchRequested = false;
  let activeCount = 0;
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;

  const pending: PendingTask[] = [];
  const drainWaiters: Array<() => void> = [];
  const activeByProviderKind = new Map<string, number>();
  const activeByThread = new Set<string>();
  const activeControllersByThread = new Map<string, AbortController>();

  const pauses = createCompanyPauses({
    bus,
    setStatus: (companyId, status) => companiesRepo.setStatus(companyId, status),
    onChange: (companyId) => {
      announcePausedTurns(companyId);
      scheduleDispatch();
    },
  });

  const enqueueAgentReply: EnqueueAgentReplyFn = ({ threadId, employeeId, triggerMessageId }) =>
    enqueuePending({ kind: 'agent-reply', threadId, employeeId, messageId: triggerMessageId });

  const memory = createThreadMemory(opts);
  const runTurn = createTurnRunner({
    ...opts,
    memory,
    enqueueAgentReply,
    materializeColleagueAssignment: createColleagueAssignment(opts),
  });

  function notifyDrainIfIdle(): void {
    if (activeCount === 0 && drainWaiters.length > 0) {
      const waiters = drainWaiters.splice(0, drainWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  function getProviderCap(providerKind: string | undefined): number {
    if (!providerKind) return Number.POSITIVE_INFINITY;
    const configured = currentProviderCaps[providerKind];
    return configured === undefined
      ? Number.POSITIVE_INFINITY
      : normalizePositiveInt(configured, 1);
  }

  /**
   * Whether budgets let this turn start. One that needs a decision, or whose
   * workspace was just paused, stays queued; one that is refused outright fails.
   */
  async function admitByBudget(task: PendingTask, companyId: string): Promise<boolean> {
    const admission = await budgetGovernance?.assertExecutionAllowed?.({
      companyId,
      employeeId: task.employeeId,
      executionKind: 'agentic',
    });
    if (!admission || admission.allowed) return true;
    if (!pending.includes(task)) return false;
    if (task.meetingPrompt !== undefined) {
      refuse(task, companyId, new Error(admission.reason ?? 'A budget does not allow it.'));
      return false;
    }

    const approval = admission.approvalItem?.status === 'pending' ? admission.approvalItem : null;
    if (!approval && pauses.reasonsFor(companyId).length > 0) return false;
    if (approval && task.heldFor === 'budget-approval') return false;

    const reason =
      admission.reason ??
      (approval
        ? 'Execution is waiting on budget approval before the run can start.'
        : 'Execution is blocked by budget policy before the run can start.');
    memory.recordRunCheckpoint({
      companyId,
      threadId: task.threadId,
      employeeId: task.employeeId,
      rows: messagesRepo.listByThread(task.threadId),
      packedContext: null,
      checkpointKind: approval ? 'approval-blocked' : 'budget-blocked',
      progressSummary: approval
        ? 'Run could not start because budget approval is still pending.'
        : 'Run could not start because budget policy blocked execution.',
      blockers: [
        {
          kind: approval ? 'approval' : 'budget',
          refId: approval?.id ?? admission.policy?.id ?? admission.approvalItem?.id ?? null,
          summary: reason,
        },
      ],
      nextAction: approval
        ? 'Review the pending budget approval. The run starts once it is approved.'
        : 'Adjust the budget policy or approval state, then retry from the latest checkpoint.',
      unresolvedApprovalRefs: approval ? [approval.id] : [],
      resumeOrigin: latestResumeOrigin(runCheckpointService, companyId, task.threadId),
    });

    if (approval) hold(task, companyId, 'budget-approval');
    else refuse(task, companyId, new Error(reason));
    return false;
  }

  /**
   * Tell the dashboard a turn was refused before it started — a provider the
   * privacy tier forbids, a missing API key, a disabled provider. Every caller
   * otherwise only logs the rejection, so the employee would just never
   * answer. Best-effort: the caller still receives the error.
   */
  function reportRefusedTurn(task: PendingTask, companyId: string, err: unknown): void {
    try {
      bus.emit({
        type: 'work.failed',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: {
          threadId: task.threadId,
          employeeId: task.employeeId,
          messageId: task.messageId,
          error: err instanceof Error ? err.message : String(err),
        },
      });
      markWorkFailureReported(err);
    } catch (emitErr) {
      console.error(
        `[orchestrator] failed to report a refused turn for thread=${task.threadId} ` +
          `employee=${task.employeeId}:`,
        emitErr,
      );
    }
  }

  /** Failing to write the row must not keep the person from an answer now. */
  function remember(task: TurnTask): void {
    if (task.meetingPrompt !== undefined) return;
    try {
      turnRequestsRepo.add(task);
    } catch (err) {
      console.error(
        `[orchestrator] a queued turn would not survive a restart, thread=${task.threadId}:`,
        err,
      );
    }
  }

  /** The turn started, or never will. */
  function forget(task: PendingTask): void {
    if (task.meetingPrompt === undefined) turnRequestsRepo.remove(task);
  }

  /** Takes a turn out of the queue and tells its caller why. */
  function drop(task: PendingTask, err: unknown): void {
    const index = pending.indexOf(task);
    if (index === -1) return;
    pending.splice(index, 1);
    if (!(err instanceof AppClosingError)) forget(task);
    task.reject(err);
  }

  /** Drops a turn that may not start, and tells the person. */
  function refuse(task: PendingTask, companyId: string, err: unknown): void {
    if (!pending.includes(task)) return;
    reportRefusedTurn(task, companyId, err);
    drop(task, err);
  }

  /** Keeps a turn queued and tells the person what it waits for, once per reason. */
  function hold(task: PendingTask, companyId: string, holdReason: WorkHoldReason): void {
    if (task.heldFor === holdReason) return;
    task.heldFor = holdReason;
    const { threadId, employeeId, messageId } = task;
    const employeeName = employeesRepo.getById(employeeId)?.name ?? 'The employee';
    try {
      bus.emit<WorkQueuedPayload>({
        type: 'work.queued',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: {
          threadId,
          employeeId,
          messageId,
          holdReason,
          message: describeHold(holdReason, employeeName),
        },
      });
    } catch (err) {
      console.error(`[orchestrator] failed to announce a held turn for thread=${threadId}:`, err);
    }
  }

  /** Why this turn may not start now. A turn in a meeting is what the meeting pause makes room for. */
  function pausesOf(task: PendingTask, companyId: string): PauseReason[] {
    const reasons = pauses.reasonsFor(companyId);
    return task.meetingPrompt === undefined
      ? reasons
      : reasons.filter((reason) => reason !== 'meeting');
  }

  /** Tells every queued turn of this company what the pause means for it. */
  function announcePausedTurns(companyId: string): void {
    const [reason] = pauses.reasonsFor(companyId);
    for (const task of pending) {
      if (task.meetingPrompt !== undefined) continue;
      if (threadsRepo.getById(task.threadId)?.companyId !== companyId) continue;
      if (reason) hold(task, companyId, reason);
      else task.heldFor = undefined;
    }
  }

  /** Gives up turns that wait. Returns them. */
  function cancelPending(applies: (task: PendingTask) => boolean): PendingTask[] {
    const canceled = pending.filter(applies);
    for (const task of canceled) {
      drop(task, new Error('Run canceled by user'));
      if (task.meetingPrompt !== undefined) continue;
      // The same empty reply a stopped run leaves.
      messagesRepo.append({
        threadId: task.threadId,
        authorId: task.employeeId,
        authorKind: 'employee',
        content: '',
      });
    }
    return canceled;
  }

  /** Nobody pressed Stop on these, so the person is told, and nothing goes on waiting for them. */
  function dropForArchive(companyId: string, applies: (task: PendingTask) => boolean): void {
    for (const task of cancelPending(applies)) {
      if (task.meetingPrompt === undefined) {
        reportRefusedTurn(task, companyId, new Error(DROPPED_BY_ARCHIVE_MESSAGE));
      }
    }
  }

  function hasProviderSlot(providerKind: string | undefined): boolean {
    if (!providerKind) return true;
    return (activeByProviderKind.get(providerKind) ?? 0) < getProviderCap(providerKind);
  }

  const isArchived = (companyId: string) => companiesRepo.getById(companyId)?.status === 'archived';

  async function selectNextDispatchable(): Promise<{
    task: PendingTask;
    companyId: string;
    provider: ResolvedProvider;
  } | null> {
    // A copy, because the queue changes while this waits: turns arrive and are stopped.
    for (const task of [...pending]) {
      if (!pending.includes(task) || activeByThread.has(task.threadId)) continue;

      const thread = threadsRepo.getById(task.threadId);
      if (!thread) {
        drop(task, new Error(`orchestrator: thread not found: ${task.threadId}`));
        continue;
      }
      const { companyId } = thread;
      if (isArchived(companyId)) {
        if (task.meetingPrompt === undefined) {
          dropForArchive(companyId, (waiting) => waiting === task);
        } else refuse(task, companyId, new Error('This workspace is archived.'));
        continue;
      }
      const [pauseReason] = pausesOf(task, companyId);
      if (pauseReason && task.meetingPrompt !== undefined) {
        refuse(task, companyId, new Error(describePause(pauseReason)));
      }
      if (pauseReason) continue;

      const employee = findStaff(employeesRepo, task.employeeId);
      if (!employee) {
        drop(task, new Error(`orchestrator: employee not found: ${task.employeeId}`));
        continue;
      }
      if (employee.companyId !== companyId) {
        drop(
          task,
          new Error(
            `orchestrator: employee ${task.employeeId} does not belong to ` +
              `thread ${task.threadId}'s company`,
          ),
        );
        continue;
      }

      let provider: ResolvedProvider;
      try {
        if (!(await admitByBudget(task, companyId))) continue;
        provider = await resolveProvider(employee);
      } catch (err) {
        refuse(task, companyId, err);
        continue;
      }

      if (shuttingDown) return null;
      // Looked at again: the budget and the provider took a while.
      if (activeByThread.has(task.threadId) || pausesOf(task, companyId).length > 0) continue;
      if (isArchived(companyId)) continue;
      if (!hasProviderSlot(provider.providerKind)) continue;

      const index = pending.indexOf(task);
      if (index === -1) continue;
      pending.splice(index, 1);
      return { task, companyId, provider };
    }
    return null;
  }

  function scheduleDispatch(): void {
    if (dispatching || paused || shuttingDown) {
      if (dispatching && !paused && !shuttingDown) {
        dispatchRequested = true;
      }
      notifyDrainIfIdle();
      return;
    }
    dispatching = true;
    void (async () => {
      try {
        while (!paused && !shuttingDown && activeCount < currentSlots) {
          const next = await selectNextDispatchable();
          if (!next) break;
          if (paused || shuttingDown || activeCount >= currentSlots) {
            pending.unshift(next.task);
            break;
          }

          const controller = new AbortController();
          activeCount++;
          activeByThread.add(next.task.threadId);
          activeControllersByThread.set(next.task.threadId, controller);
          if (next.provider.providerKind) {
            activeByProviderKind.set(
              next.provider.providerKind,
              (activeByProviderKind.get(next.provider.providerKind) ?? 0) + 1,
            );
          }
          pauses.turnStarted(next.companyId);

          let hasRun = false;
          const runPromise = runTurn(next.task, next.provider, controller.signal, () => {
            hasRun = true;
            forget(next.task);
          }).catch((err: unknown) => {
            // `runAgent` reports the failure of a run. Before there is one, nobody else does.
            if (!hasRun) {
              reportRefusedTurn(next.task, next.companyId, err);
              if (!shuttingDown) forget(next.task);
            }
            throw err;
          });

          runPromise.then(next.task.resolve, next.task.reject).finally(() => {
            activeCount--;
            activeByThread.delete(next.task.threadId);
            if (activeControllersByThread.get(next.task.threadId) === controller) {
              activeControllersByThread.delete(next.task.threadId);
            }
            if (next.provider.providerKind) {
              const remaining = (activeByProviderKind.get(next.provider.providerKind) ?? 1) - 1;
              if (remaining <= 0) {
                activeByProviderKind.delete(next.provider.providerKind);
              } else {
                activeByProviderKind.set(next.provider.providerKind, remaining);
              }
            }
            pauses.turnFinished(next.companyId);
            notifyDrainIfIdle();
            scheduleDispatch();
          });
        }
      } finally {
        dispatching = false;
        if (
          dispatchRequested &&
          !paused &&
          !shuttingDown &&
          activeCount < currentSlots &&
          pending.length > 0
        ) {
          dispatchRequested = false;
          scheduleDispatch();
        } else {
          dispatchRequested = false;
          notifyDrainIfIdle();
        }
      }
    })();
  }

  /** Lets running turns finish for a moment, then ends them: quitting must not wait for a long answer. */
  async function endRunningTurns(): Promise<void> {
    if (activeCount === 0) return;
    const idle = new Promise<void>((resolve) => {
      drainWaiters.push(resolve);
    });
    if (await settlesWithin(idle, shutdownGraceMs)) return;
    for (const controller of activeControllersByThread.values()) {
      controller.abort(new AppClosingError());
    }
    if (!(await settlesWithin(idle, SHUTDOWN_ABORT_WAIT_MS))) {
      console.warn(`[orchestrator] ${activeCount} turn(s) did not end before the app closed`);
    }
  }

  function enqueuePending(task: TurnTask): Promise<void> {
    if (shuttingDown) {
      // A turn that is still ending may hand work to a colleague, who then starts next time.
      remember(task);
      return Promise.reject(
        new AppClosingError('orchestrator: cannot enqueue — orchestrator is shutting down'),
      );
    }
    return new Promise<void>((resolve, reject) => {
      const queued: PendingTask = { ...task, resolve, reject };
      pending.push(queued);
      remember(queued);
      const companyId = threadsRepo.getById(task.threadId)?.companyId;
      const [pauseReason] = companyId ? pauses.reasonsFor(companyId) : [];
      if (companyId && pauseReason && task.meetingPrompt === undefined) {
        hold(queued, companyId, pauseReason);
      }
      scheduleDispatch();
    });
  }

  return {
    enqueueChat(args: EnqueueChatArgs): Promise<void> {
      return enqueuePending({
        kind: 'chat',
        threadId: args.threadId,
        employeeId: args.employeeId,
        messageId: args.userMessageId,
      });
    },

    enqueueAgentReply(args: EnqueueAgentReplyArgs): Promise<void> {
      return enqueueAgentReply(args);
    },

    runMeetingTurn({ threadId, employeeId, messageId, prompt }: MeetingTurnArgs): Promise<void> {
      return enqueuePending({
        kind: 'agent-reply',
        threadId,
        employeeId,
        messageId,
        meetingPrompt: prompt,
      });
    },

    stopThread(threadId: string): boolean {
      let stopped = false;
      const controller = activeControllersByThread.get(threadId);
      if (controller && !controller.signal.aborted) {
        controller.abort();
        stopped = true;
      }
      if (cancelPending((task) => task.threadId === threadId).length > 0) {
        stopped = true;
        scheduleDispatch();
      }
      return stopped;
    },

    pause(): void {
      paused = true;
    },

    resume(): void {
      if (shuttingDown) return;
      paused = false;
      scheduleDispatch();
    },

    pauseCompany(companyId: string, reason: PauseReason = 'meeting'): Promise<void> {
      pauses.pause(companyId, reason);
      return pauses.drained(companyId);
    },

    resumeCompany(companyId: string, reason: PauseReason = 'meeting'): void {
      pauses.resume(companyId, reason);
    },

    isCompanyPaused(companyId: string, reason?: PauseReason): boolean {
      const reasons = pauses.reasonsFor(companyId);
      return reason ? reasons.includes(reason) : reasons.length > 0;
    },

    restoreCompanyPause(companyId: string, reasons: readonly PauseReason[]): void {
      pauses.restore(companyId, reasons);
    },

    retryHeldTurns: scheduleDispatch,

    dropQueuedTurns(companyId: string): void {
      dropForArchive(
        companyId,
        (task) => threadsRepo.getById(task.threadId)?.companyId === companyId,
      );
    },

    shutdown(): Promise<void> {
      if (shutdownPromise) return shutdownPromise;
      shuttingDown = true;
      paused = true;
      for (const task of [...pending]) {
        drop(task, new AppClosingError());
      }
      shutdownPromise = endRunningTurns();
      return shutdownPromise;
    },

    updateConcurrency(args: UpdateConcurrencyArgs): void {
      if (args.slots !== undefined) {
        currentSlots = normalizePositiveInt(args.slots, currentSlots);
      }
      if (args.providerCaps !== undefined) {
        currentProviderCaps = {
          ...currentProviderCaps,
          ...normalizeProviderCaps(args.providerCaps),
        };
      }
      if (!paused && !shuttingDown) {
        scheduleDispatch();
      }
    },

    get bus() {
      return bus;
    },
  };
}

// Proactive dispatcher helper for proactive work execution
export { createProactiveDispatcher } from './proactive-dispatch.js';
