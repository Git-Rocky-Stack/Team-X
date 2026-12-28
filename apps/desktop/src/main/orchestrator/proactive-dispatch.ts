/**
 * Proactive dispatcher — integration layer for proactive work execution.
 *
 * This module provides createProactiveDispatcher, a helper that prepares
 * proactive work for the orchestrator. It creates threads and trigger
 * messages, validates budget governance and pause state, emits proactive.*
 * events, and then uses the existing orchestrator.enqueueChat path for
 * actual dispatch.
 *
 * Design rationale:
 * - Reuses existing orchestrator concurrency model and work queue
 * - Proactive work shares slots with chat — no separate concurrency limit
 * - All proactive-specific logic lives here — orchestrator remains unchanged
 * - Event emission provides renderer visibility into proactive state
 *
 * Phase 6 — Proactive Execution System — Slice 2
 */

import type {
  EventType,
  ExtensionsAutonomyMode,
  ProactiveBlockedPayload,
  ProactiveBudgetBlockedPayload,
  ProactiveErrorPayload,
  ProactiveWorkStartedPayload,
} from '@team-x/shared-types';

import type { EnqueueChatArgs } from './contracts.js';
import { describeScannedTicket } from './turn-instruction.js';

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface ProactiveDispatcherDeps {
  orchestrator: {
    enqueueChat(args: EnqueueChatArgs): Promise<void>;
    isCompanyPaused(companyId: string): boolean;
  };
  threadsRepo: {
    create(input: {
      companyId: string;
      kind: string;
      createdBy: string;
      ticketId?: string;
    }): string;
  };
  ticketsRepo: {
    getById(id: string): {
      id: string;
      title: string;
      description: string;
      status: string;
      assigneeId: string | null;
    } | null;
  };
  messagesRepo: {
    append(input: {
      threadId: string;
      authorId: string;
      authorKind: string;
      content: string;
    }): string;
  };
  employeesRepo: {
    getById(id: string): { id: string; companyId: string; isSystem?: boolean } | null;
  };
  companiesRepo: {
    getById(id: string): { id: string; status: string } | null;
  };
  bus: {
    emit<T>(input: {
      type: EventType;
      companyId: string;
      actorId: string;
      actorKind: string;
      payload: T;
    }): unknown;
  };
  /**
   * Real autonomy posture for the workspace. The `proactive.blocked`
   * audit payload carries `autonomyMode`, and it used to be the literal
   * `'balanced'` — so an operator running `conservative` or `autonomous`
   * had their audit trail record a mode they were never in. Optional so
   * existing callers keep compiling; when absent the payload falls back
   * to `'balanced'`, matching the settings default.
   */
  settingsRepo?: {
    getProactive(): { enabled: boolean; autonomyMode: ExtensionsAutonomyMode };
  };
  /** Whether the workspace may still start work on its own. */
  isProactiveEnabled(companyId: string): boolean;
  budgetGovernance?: {
    assertExecutionAllowed(args: {
      companyId: string;
      employeeId?: string | null;
      ticketId?: string | null;
      executionKind: 'agentic' | 'routine' | 'copilot';
    }): Promise<{
      allowed: boolean;
      policy: { id: string } | null;
      reason: string | null;
    }>;
  };
  now?: () => number;
}

export type ProactiveTrigger = 'goal_decompose' | 'work_scan' | 'background_monitor';

export interface EnqueueProactiveArgs {
  companyId: string;
  employeeId: string;
  trigger: ProactiveTrigger;
  triggerId: string;
  sourceGoalId?: string;
  sourceTicketId?: string;
}

export interface ProactiveEnqueueSuccess {
  success: true;
  threadId: string;
  userMessageId: string;
}

export interface ProactiveEnqueueError {
  success: false;
  error:
    | 'employee_not_found'
    | 'employee_company_mismatch'
    | 'company_not_found'
    | 'company_archived'
    | 'company_paused'
    | 'budget_blocked'
    /**
     * Somebody closed or took the ticket first, or switched proactive work off.
     * Nothing went wrong, so nothing is reported.
     */
    | 'not_needed'
    | 'enqueue_failed';
  reason?: string;
}

export type ProactiveEnqueueResult = ProactiveEnqueueSuccess | ProactiveEnqueueError;

export interface ProactiveDispatcher {
  enqueueProactive(args: EnqueueProactiveArgs): Promise<ProactiveEnqueueResult>;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export function createProactiveDispatcher(deps: ProactiveDispatcherDeps): ProactiveDispatcher {
  const now = deps.now ?? Date.now;

  /**
   * Read the workspace's real autonomy posture for audit payloads.
   *
   * A settings read must never be able to suppress the blocked event
   * itself — losing the audit record is strictly worse than recording the
   * default — so a throwing repo degrades to `'balanced'` rather than
   * propagating.
   */
  function resolveAutonomyMode(): ExtensionsAutonomyMode {
    if (!deps.settingsRepo) return 'balanced';
    try {
      return deps.settingsRepo.getProactive().autonomyMode;
    } catch (err) {
      console.warn('[proactive-dispatch] failed to read autonomy mode for audit payload', err);
      return 'balanced';
    }
  }

  /**
   * Build trigger message content based on trigger type and context.
   */
  function buildTriggerMessage(args: {
    trigger: ProactiveTrigger;
    triggerId: string;
    sourceGoalId?: string;
    ticket: { title: string; description: string } | null;
  }): string {
    const { trigger, triggerId, sourceGoalId, ticket } = args;

    switch (trigger) {
      case 'goal_decompose':
        return `Decompose goal ${sourceGoalId || triggerId} into actionable tickets and projects. Use the decompose_project tool to generate a structured breakdown with milestones, specific tickets, suggested assignees, dependencies, and priority levels.`;

      case 'work_scan':
        return describeScannedTicket(triggerId, ticket ?? { title: '', description: '' });

      case 'background_monitor':
        return `Background monitoring task ${triggerId}. Scan for unassigned tickets, stalled work, or optimization opportunities. Report findings and take action where authority permits.`;

      default:
        return `Proactive work triggered: ${trigger} (${triggerId}).`;
    }
  }

  /**
   * Emit proactive work started event.
   */
  function emitWorkStarted(args: {
    companyId: string;
    employeeId: string;
    threadId: string;
    triggerId: string;
    triggerKind: ProactiveTrigger;
    goalId: string | null;
    ticketId: string | null;
  }): void {
    const { companyId, employeeId, threadId, triggerId, triggerKind, goalId, ticketId } = args;

    const payload: ProactiveWorkStartedPayload = {
      triggerId,
      triggerKind,
      runId: triggerId,
      threadId,
      employeeId,
      goalId,
      ticketId,
      startedAt: now(),
    };

    try {
      deps.bus.emit({
        type: 'proactive.work_started',
        companyId,
        actorId: employeeId,
        actorKind: 'employee',
        payload,
      });
    } catch (err) {
      console.warn('[proactive-dispatch] failed to emit work_started event', err);
    }
  }

  /**
   * Emit proactive blocked event.
   */
  function emitBlocked(args: {
    companyId: string;
    employeeId: string;
    triggerId: string;
    reason: 'pause' | 'authority';
    explanation: string;
  }): void {
    const { companyId, employeeId, triggerId, reason, explanation } = args;

    const payload: ProactiveBlockedPayload = {
      triggerId,
      reason,
      explanation,
      autonomyMode: resolveAutonomyMode(),
      blockedAt: now(),
    };

    try {
      deps.bus.emit({
        type: 'proactive.blocked',
        companyId,
        actorId: employeeId,
        actorKind: 'employee',
        payload,
      });
    } catch (err) {
      console.warn('[proactive-dispatch] failed to emit blocked event', err);
    }
  }

  /**
   * Emit proactive budget blocked event.
   */
  function emitBudgetBlocked(args: {
    companyId: string;
    employeeId: string;
    triggerId: string;
    reason: string;
    policyId?: string | null;
  }): void {
    const { companyId, employeeId, triggerId, reason, policyId } = args;

    const payload: ProactiveBudgetBlockedPayload = {
      triggerId,
      policyId: policyId ?? null,
      reason,
      blockedAt: now(),
    };

    try {
      deps.bus.emit({
        type: 'proactive.budget_blocked',
        companyId,
        actorId: employeeId,
        actorKind: 'employee',
        payload,
      });
    } catch (err) {
      console.warn('[proactive-dispatch] failed to emit budget_blocked event', err);
    }
  }

  /**
   * Emit proactive error event.
   */
  function emitError(args: {
    companyId: string;
    employeeId: string;
    operation: string;
    message: string;
  }): void {
    const { companyId, employeeId, operation, message } = args;

    const payload: ProactiveErrorPayload = {
      operation,
      message,
      recoverable: true,
      errorAt: now(),
    };

    try {
      deps.bus.emit({
        type: 'proactive.error',
        companyId,
        actorId: employeeId,
        actorKind: 'employee',
        payload,
      });
    } catch (err) {
      console.warn('[proactive-dispatch] failed to emit error event', err);
    }
  }

  /**
   * Enqueue proactive work for execution.
   *
   * Flow:
   * 1. Validate employee exists and belongs to company
   * 2. Validate company exists
   * 3. Check budget governance (if configured)
   * 4. Check that the company is neither archived nor paused, that proactive
   *    work is still switched on, and that a ticket found by a scan is still
   *    open and unassigned
   * 5. Create proactive thread, linked to its ticket
   * 6. Append trigger message from system
   * 7. Call orchestrator.enqueueChat
   * 8. Emit proactive.work_started event once the run is open
   */
  async function enqueueProactive(args: EnqueueProactiveArgs): Promise<ProactiveEnqueueResult> {
    const { companyId, employeeId, trigger, triggerId, sourceGoalId, sourceTicketId } = args;
    const isScan = trigger === 'work_scan';
    const ticketId = sourceTicketId ?? (isScan ? triggerId : null);

    // 1. Validate employee
    const employee = deps.employeesRepo.getById(employeeId);
    if (!employee) {
      return { success: false, error: 'employee_not_found' };
    }

    if (employee.companyId !== companyId) {
      return { success: false, error: 'employee_company_mismatch' };
    }

    // 2. Validate company
    const company = deps.companiesRepo.getById(companyId);
    if (!company) {
      return { success: false, error: 'company_not_found' };
    }

    // 3. Check budget governance
    if (deps.budgetGovernance) {
      try {
        const admission = await deps.budgetGovernance.assertExecutionAllowed({
          companyId,
          employeeId,
          ticketId,
          executionKind: 'agentic',
        });

        if (!admission.allowed) {
          const reason = admission.reason ?? 'Budget policy blocked execution.';
          emitBudgetBlocked({
            companyId,
            employeeId,
            triggerId,
            reason,
            policyId: admission.policy?.id ?? null,
          });
          return { success: false, error: 'budget_blocked', reason };
        }
      } catch (err) {
        console.warn('[proactive-dispatch] budget check failed', err);
        return {
          success: false,
          error: 'enqueue_failed',
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // 4. Check company state. A scan runs on while its workspace is archived.
    if (deps.companiesRepo.getById(companyId)?.status === 'archived') {
      return { success: false, error: 'company_archived' };
    }
    if (deps.orchestrator.isCompanyPaused(companyId)) {
      emitBlocked({
        companyId,
        employeeId,
        triggerId,
        reason: 'pause',
        explanation: 'Company is currently paused (meeting in progress).',
      });
      return { success: false, error: 'company_paused' };
    }

    // Switched off while an earlier reply ran or the budgets were asked.
    if (!deps.isProactiveEnabled(companyId)) return { success: false, error: 'not_needed' };

    // The scan listed the ticket a while ago, before the replies to earlier ones.
    const ticket = ticketId ? deps.ticketsRepo.getById(ticketId) : null;
    if (isScan && (ticket?.status !== 'open' || ticket.assigneeId !== null)) {
      return { success: false, error: 'not_needed' };
    }

    // 5. Create proactive thread
    const threadId = deps.threadsRepo.create({
      companyId,
      kind: 'proactive',
      createdBy: employeeId,
      ...(ticket ? { ticketId: ticket.id } : {}),
    });

    // 6. Append trigger message
    const triggerMessage = buildTriggerMessage({
      trigger,
      triggerId: ticket?.id ?? triggerId,
      sourceGoalId,
      ticket,
    });

    const userMessageId = deps.messagesRepo.append({
      threadId,
      authorId: 'system',
      authorKind: 'system',
      content: triggerMessage,
    });

    // 7. Enqueue via orchestrator
    let hasStarted = false;
    try {
      await deps.orchestrator.enqueueChat({
        threadId,
        employeeId,
        userMessageId,
        ...(isScan && ticket
          ? { source: { kind: 'work-scan' as const, ticketId: ticket.id } }
          : {}),
        onStarted: () => {
          hasStarted = true;
          // 8. Emit work started event
          emitWorkStarted({
            companyId,
            employeeId,
            threadId,
            triggerId,
            triggerKind: trigger,
            goalId: sourceGoalId ?? null,
            ticketId,
          });
        },
      });
      if (!hasStarted) return { success: false, error: 'not_needed' };

      return {
        success: true,
        threadId,
        userMessageId,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      emitError({
        companyId,
        employeeId,
        operation: 'enqueueProactive',
        message,
      });

      return {
        success: false,
        error: 'enqueue_failed',
        reason: message,
      };
    }
  }

  return {
    enqueueProactive,
  };
}
