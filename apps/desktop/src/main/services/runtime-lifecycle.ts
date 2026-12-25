/**
 * Follows one call of an external runtime: its session, its hold on the ticket,
 * its heartbeats with their budget checks, and its entries in the audit log.
 */

import type { StreamUsage } from '@team-x/provider-router';
import type { RuntimeProfile } from '@team-x/shared-types';

import type { EmployeeRow } from '../db/repos/employees.js';
import type { TicketCheckoutsRepo } from '../db/repos/ticket-checkouts.js';

import { MayStillRunError } from './kill-process-tree.js';
import type {
  RuntimeAuditContext,
  RuntimeAuditNormalizer,
} from './runtime-audit-normalizer-service.js';
import type { RuntimeSessionService } from './runtime-session-service.js';
import type { RuntimeWorkspacePaths } from './runtime-workspace-service.js';

export interface RuntimeLifecycleDeps {
  runtimeSessionService?: RuntimeSessionService;
  ticketCheckoutsRepo?: TicketCheckoutsRepo;
  runtimeAuditNormalizer?: RuntimeAuditNormalizer;
  budgetAdmissionGate?: RuntimeBudgetAdmissionGate;
  checkoutLeaseMs: number;
  now: () => number;
}

interface ActiveRuntimeLifecycle {
  heartbeat(input: { message: string; usage?: StreamUsage }): Promise<void>;
  recordOutput(input: { text: string; usage: StreamUsage }): void;
  complete(input: { usage: StreamUsage }): Promise<void>;
  fail(input: { error: unknown }): void;
}

export interface RuntimeBudgetAdmissionGate {
  assertExecutionAllowed(input: {
    companyId: string;
    employeeId?: string | null;
    threadId?: string | null;
    ticketId?: string | null;
    runtimeProfileId?: string | null;
    runId?: string | null;
    executionKind: 'agentic';
  }): Promise<{
    allowed: boolean;
    reason: string | null;
    policy: { id: string; scopeKind: string; scopeRefId: string } | null;
    approvalItem: { id: string; status: string } | null;
  }>;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return String(error);
}

function isAbortLike(error: unknown): boolean {
  if (error instanceof MayStillRunError) return isAbortLike(error.cause);
  if (error instanceof DOMException) return error.name === 'AbortError';
  if (error instanceof Error)
    return error.name === 'AbortError' || /aborted|canceled/i.test(error.message);
  return false;
}

function usageDeltaJson(usage: StreamUsage | undefined): string {
  return JSON.stringify(
    usage
      ? {
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
        }
      : {},
  );
}

function usageDelta(usage: StreamUsage | undefined) {
  return usage
    ? {
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
      }
    : null;
}

export function startRuntimeLifecycle(args: {
  deps: RuntimeLifecycleDeps;
  employee: EmployeeRow;
  profile: RuntimeProfile;
  transport: 'command' | 'http';
  endpointUrl?: string | null;
  workspace: RuntimeWorkspacePaths | null;
  runId?: string | null;
  threadId?: string | null;
  currentTicketId?: string | null;
}): ActiveRuntimeLifecycle | null {
  const service = args.deps.runtimeSessionService;
  const checkoutsRepo = args.deps.ticketCheckoutsRepo;
  const runtimeAudit = args.deps.runtimeAuditNormalizer;
  if (!service && !checkoutsRepo && !runtimeAudit) return null;

  const startedAt = args.deps.now();
  const currentRunId = args.runId ?? null;
  const currentThreadId = args.threadId ?? null;
  const currentTicketId = args.currentTicketId ?? null;
  let leaseExpiresAt =
    currentTicketId && checkoutsRepo ? startedAt + args.deps.checkoutLeaseMs : null;
  let terminal = false;
  let checkoutId: string | null = null;
  let checkoutReleased = false;
  const session = service?.start({
    companyId: args.employee.companyId,
    employeeId: args.employee.id,
    runtimeProfileId: args.profile.id,
    adapterKind: args.profile.kind,
    currentRunId,
    currentTicketId,
    endpointUrl: args.endpointUrl ?? null,
    workspacePath: args.workspace?.workspace ?? null,
    leaseExpiresAt,
    capabilities: {
      transport: args.transport,
      payloadVersion: 'team-x-runtime-v1',
      managedWorkspace: Boolean(args.workspace),
      heartbeatContract: 'team-x-runtime-heartbeat-v1',
    },
    now: startedAt,
  });

  const auditContext = (): RuntimeAuditContext => ({
    companyId: args.employee.companyId,
    employeeId: args.employee.id,
    runtimeProfileId: args.profile.id,
    adapterKind: args.profile.kind,
    transport: args.transport,
    sessionId: session?.id ?? null,
    runId: currentRunId,
    threadId: currentThreadId,
    ticketId: currentTicketId,
    checkoutId,
    workspacePath: args.workspace?.workspace ?? null,
    endpointUrl: args.endpointUrl ?? null,
    leaseExpiresAt,
  });

  runtimeAudit?.emit({
    ...auditContext(),
    type: 'runtime.session.started',
    status: 'starting',
    message: 'Runtime session started.',
  });

  const blockRuntime = (message: string, now: number): never => {
    terminal = true;
    if (service && session) {
      service.heartbeat({
        sessionId: session.id,
        status: 'blocked',
        currentRunId,
        currentTicketId,
        leaseExpiresAt: null,
        message,
        now,
      });
    }
    if (checkoutId && checkoutsRepo && !checkoutReleased) {
      checkoutsRepo.release({
        checkoutId,
        status: 'blocked',
        releaseReason: message,
        now,
      });
      checkoutReleased = true;
    }
    if (service && session) {
      service.end(session.id, {
        status: 'blocked',
        failureReason: message,
        now,
      });
    }
    runtimeAudit?.emit({
      ...auditContext(),
      type: 'runtime.execution.failed',
      status: 'blocked',
      message,
    });
    throw new Error(message);
  };

  const assertHeartbeatBudgetAllowed = async () => {
    if (!args.deps.budgetAdmissionGate) return;
    const admission = await args.deps.budgetAdmissionGate.assertExecutionAllowed({
      companyId: args.employee.companyId,
      employeeId: args.employee.id,
      threadId: currentThreadId,
      ticketId: currentTicketId,
      runtimeProfileId: args.profile.id,
      runId: currentRunId,
      executionKind: 'agentic',
    });
    if (admission.allowed) return;
    const message =
      admission.reason ??
      `Runtime heartbeat blocked by budget policy${admission.policy ? ` "${admission.policy.id}"` : ''}.`;
    blockRuntime(`[runtime-budget] ${message}`, args.deps.now());
  };

  const heartbeat = async (input: { message: string; usage?: StreamUsage }) => {
    if (terminal) return;
    await assertHeartbeatBudgetAllowed();
    const timestamp = args.deps.now();
    if (currentTicketId && checkoutsRepo && checkoutId && !checkoutReleased) {
      leaseExpiresAt = timestamp + args.deps.checkoutLeaseMs;
      checkoutsRepo.heartbeat(checkoutId, {
        now: timestamp,
        expiresAt: leaseExpiresAt,
      });
    }
    if (service && session) {
      service.heartbeat({
        sessionId: session.id,
        status: 'working',
        currentRunId,
        currentTicketId,
        leaseExpiresAt,
        costDeltaJson: usageDeltaJson(input.usage),
        message: input.message,
        now: timestamp,
      });
    }
    runtimeAudit?.emit({
      ...auditContext(),
      type: 'runtime.heartbeat',
      status: 'working',
      message: input.message,
      usage: usageDelta(input.usage),
    });
  };

  if (currentTicketId && checkoutsRepo) {
    const claimNow = args.deps.now();
    leaseExpiresAt = claimNow + args.deps.checkoutLeaseMs;
    const claim = checkoutsRepo.claim({
      companyId: args.employee.companyId,
      ticketId: currentTicketId,
      employeeId: args.employee.id,
      runtimeSessionId: session?.id ?? null,
      runId: currentRunId,
      expiresAt: leaseExpiresAt,
      now: claimNow,
    });
    if (claim.outcome === 'conflict') {
      const message = '[runtime-checkout] Someone else is already working on this ticket.';
      if (service && session) {
        service.heartbeat({
          sessionId: session.id,
          status: 'blocked',
          currentRunId,
          currentTicketId,
          leaseExpiresAt: null,
          message,
          now: claimNow,
        });
        service.end(session.id, {
          status: 'blocked',
          failureReason: message,
          now: claimNow,
        });
      }
      runtimeAudit?.emit({
        ...auditContext(),
        type: 'runtime.checkout.conflict',
        status: 'blocked',
        message,
        conflictingCheckoutId: claim.conflictingCheckout.id,
        conflictingEmployeeId: claim.conflictingCheckout.employeeId,
      });
      throw new Error(message);
    }
    checkoutId = claim.checkout.id;
    runtimeAudit?.emit({
      ...auditContext(),
      type: 'runtime.checkout.claimed',
      status: 'working',
      message: `Runtime checkout ${claim.outcome}.`,
    });
  }

  runtimeAudit?.emit({
    ...auditContext(),
    type: 'runtime.execution.started',
    status: 'working',
    message: 'Runtime execution started.',
  });

  return {
    heartbeat,
    recordOutput(input) {
      runtimeAudit?.emit({
        ...auditContext(),
        type: 'runtime.execution.output',
        status: 'working',
        message: 'Runtime produced assistant output.',
        usage: usageDelta(input.usage),
      });
      runtimeAudit?.recordArtifact({
        ...auditContext(),
        outputText: input.text,
        usage: usageDelta(input.usage),
        createdAt: args.deps.now(),
      });
    },
    async complete(input) {
      if (terminal) return;
      await heartbeat({ message: 'Runtime execution completed.', usage: input.usage });
      const timestamp = args.deps.now();
      if (checkoutId && checkoutsRepo && !checkoutReleased) {
        checkoutsRepo.release({
          checkoutId,
          status: 'completed',
          releaseReason: 'runtime execution completed',
          now: timestamp,
        });
        checkoutReleased = true;
      }
      if (service && session) {
        service.end(session.id, {
          status: 'ended',
          now: timestamp,
        });
      }
    },
    fail(input) {
      if (terminal) return;
      const message = errorMessage(input.error);
      const timestamp = args.deps.now();
      if (service && session) {
        service.heartbeat({
          sessionId: session.id,
          status: isAbortLike(input.error) ? 'ended' : 'failed',
          currentRunId,
          currentTicketId,
          leaseExpiresAt: null,
          message,
          now: timestamp,
        });
      }
      runtimeAudit?.emit({
        ...auditContext(),
        type: 'runtime.execution.failed',
        status: isAbortLike(input.error) ? 'ended' : 'failed',
        message,
      });
      if (checkoutId && checkoutsRepo && !checkoutReleased) {
        checkoutsRepo.release({
          checkoutId,
          status: 'released',
          releaseReason: message,
          now: timestamp,
        });
        checkoutReleased = true;
      }
      if (service && session) {
        service.end(session.id, {
          status: isAbortLike(input.error) ? 'ended' : 'failed',
          failureReason: isAbortLike(input.error) ? null : message,
          now: timestamp,
        });
      }
    },
  };
}
