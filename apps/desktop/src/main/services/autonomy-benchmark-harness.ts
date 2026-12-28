/** What every benchmark scenario needs: the simulated runtime and the steps it can take. */

import type {
  AutonomyBenchmarkEvidence,
  AutonomyBenchmarkMetrics,
  AutonomyBenchmarkMode,
  RuntimeAuditEventType,
  RuntimeAuditUsageDelta,
  RuntimeProfileKind,
  RuntimeSession,
  RuntimeSessionStatus,
  TicketCheckoutStatus,
} from '@team-x/shared-types';

import type { TicketCheckoutRow, TicketCheckoutsRepo } from '../db/repos/ticket-checkouts.js';

import type {
  RuntimeAuditContext,
  RuntimeAuditNormalizer,
} from './runtime-audit-normalizer-service.js';
import type { RuntimeOperationsService } from './runtime-operations-service.js';
import type { RuntimeSessionService } from './runtime-session-service.js';

type RunStatus = 'success' | 'error' | 'cancelled';

type TicketPatch = { status?: string; title?: string; description?: string };

export const BENCHMARK_MODE = 'control-plane-simulated' satisfies AutonomyBenchmarkMode;

export const DEFAULT_CHECKOUT_LEASE_MS = 5 * 60 * 1000;

export interface AutonomyBenchmarkScenarioContext {
  runtimeKind: RuntimeProfileKind;
  mode: AutonomyBenchmarkMode;
  companyId: string;
  primaryEmployeeId: string;
  secondaryEmployeeId: string;
  ticketId: string;
  runtimeProfileId: string | null;
  workspacePath: string | null;
  endpointUrl: string | null;
  now(): number;
  advance(ms: number): number;
  note(message: string): void;
  startRun(input?: { employeeId?: string; provider?: string; model?: string }): string;
  finishRun(
    runId: string,
    input: {
      status: RunStatus;
      promptTokens: number;
      completionTokens: number;
      latencyMs: number;
      costUsd: string;
      error?: string | null;
    },
  ): void;
  createTicket(input: {
    title: string;
    description?: string;
    assigneeId?: string | null;
    status?: string;
  }): string;
  updateTicket(ticketId: string, patch: TicketPatch): void;
  closeTicket(ticketId: string): void;
  runtimeSessionService: Pick<
    RuntimeSessionService,
    'start' | 'heartbeat' | 'end' | 'recover' | 'list'
  >;
  runtimeOperationsService: Pick<RuntimeOperationsService, 'snapshot'>;
  ticketCheckoutsRepo: Pick<
    TicketCheckoutsRepo,
    'claim' | 'heartbeat' | 'release' | 'listByTicket'
  >;
  runtimeAuditNormalizer: RuntimeAuditNormalizer;
  collectEvidence(): AutonomyBenchmarkEvidence;
  close?(): void | Promise<void>;
}

export function formatUsd(amount: number): string {
  return amount.toFixed(6);
}

export function assertCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function metrics(
  overrides: Partial<AutonomyBenchmarkMetrics> = {},
): AutonomyBenchmarkMetrics {
  return {
    successRate: 1,
    duplicateWorkRate: 0,
    staleRecoveryMs: null,
    costUsd: '0.000000',
    tokenCount: 0,
    latencyMs: 0,
    operatorInterventions: 0,
    artifactCompleteness: 1,
    ...overrides,
  };
}

function transportForRuntime(kind: RuntimeProfileKind): RuntimeAuditContext['transport'] {
  if (kind === 'teamx-internal') return null;
  if (kind === 'http') return 'http';
  return 'command';
}

export function auditContext(
  context: AutonomyBenchmarkScenarioContext,
  input: {
    session?: RuntimeSession | null;
    employeeId?: string;
    runId?: string | null;
    ticketId?: string | null;
    checkoutId?: string | null;
  },
): RuntimeAuditContext {
  return {
    companyId: context.companyId,
    employeeId: input.employeeId ?? input.session?.employeeId ?? context.primaryEmployeeId,
    runtimeProfileId: context.runtimeProfileId,
    adapterKind: context.runtimeKind,
    transport: transportForRuntime(context.runtimeKind),
    sessionId: input.session?.id ?? null,
    runId: input.runId ?? input.session?.currentRunId ?? null,
    threadId: null,
    ticketId: input.ticketId ?? input.session?.currentTicketId ?? null,
    checkoutId: input.checkoutId ?? null,
    workspacePath: context.workspacePath,
    endpointUrl: context.endpointUrl,
    leaseExpiresAt: input.session?.leaseExpiresAt ?? null,
  };
}

export function emitRuntimeEvent(
  context: AutonomyBenchmarkScenarioContext,
  input: Parameters<RuntimeAuditNormalizer['emit']>[0],
): void {
  context.runtimeAuditNormalizer.emit(input);
}

export function startBenchmarkSession(
  context: AutonomyBenchmarkScenarioContext,
  input: { employeeId: string; runId: string | null; ticketId: string | null },
): RuntimeSession {
  const session = context.runtimeSessionService.start({
    companyId: context.companyId,
    employeeId: input.employeeId,
    runtimeProfileId: context.runtimeProfileId,
    adapterKind: context.runtimeKind,
    currentRunId: input.runId,
    currentTicketId: input.ticketId,
    workspacePath: context.workspacePath,
    endpointUrl: context.endpointUrl,
    leaseExpiresAt: input.ticketId ? context.now() + DEFAULT_CHECKOUT_LEASE_MS : null,
    capabilities: {
      benchmarkMode: context.mode,
      benchmarkRuntimeKind: context.runtimeKind,
      heartbeatContract: 'team-x-runtime-heartbeat-v1',
    },
    now: context.now(),
  });
  emitRuntimeEvent(context, {
    ...auditContext(context, { session, runId: input.runId, ticketId: input.ticketId }),
    type: 'runtime.session.started',
    status: 'starting',
    message: 'Benchmark runtime session started.',
  });
  return session;
}

export function heartbeat(
  context: AutonomyBenchmarkScenarioContext,
  session: RuntimeSession,
  input: {
    runId: string | null;
    ticketId: string | null;
    checkoutId: string | null;
    message: string;
    usage?: RuntimeAuditUsageDelta | null;
    status?: RuntimeSessionStatus;
  },
): void {
  context.runtimeSessionService.heartbeat({
    sessionId: session.id,
    status: input.status ?? 'working',
    currentRunId: input.runId,
    currentTicketId: input.ticketId,
    message: input.message,
    costDeltaJson: JSON.stringify(input.usage ?? {}),
    leaseExpiresAt: input.ticketId ? context.now() + DEFAULT_CHECKOUT_LEASE_MS : null,
    now: context.now(),
  });
  emitRuntimeEvent(context, {
    ...auditContext(context, {
      session,
      runId: input.runId,
      ticketId: input.ticketId,
      checkoutId: input.checkoutId,
    }),
    type: 'runtime.heartbeat',
    status: input.status ?? 'working',
    message: input.message,
    usage: input.usage ?? null,
  });
}

export function emitExecutionEvent(
  context: AutonomyBenchmarkScenarioContext,
  input: {
    type: RuntimeAuditEventType;
    session: RuntimeSession | null;
    employeeId?: string;
    runId: string | null;
    ticketId: string | null;
    checkoutId?: string | null;
    status: RuntimeSessionStatus;
    message: string;
    usage?: RuntimeAuditUsageDelta | null;
  },
): void {
  emitRuntimeEvent(context, {
    ...auditContext(context, {
      session: input.session,
      employeeId: input.employeeId,
      runId: input.runId,
      ticketId: input.ticketId,
      checkoutId: input.checkoutId ?? null,
    }),
    type: input.type,
    status: input.status,
    message: input.message,
    usage: input.usage ?? null,
  });
}

export function claimTicket(
  context: AutonomyBenchmarkScenarioContext,
  input: { session: RuntimeSession; employeeId: string; runId: string; ticketId: string },
): TicketCheckoutRow {
  const claim = context.ticketCheckoutsRepo.claim({
    companyId: context.companyId,
    ticketId: input.ticketId,
    employeeId: input.employeeId,
    runtimeSessionId: input.session.id,
    runId: input.runId,
    expiresAt: context.now() + DEFAULT_CHECKOUT_LEASE_MS,
    now: context.now(),
  });

  if (claim.outcome === 'conflict') {
    emitRuntimeEvent(context, {
      ...auditContext(context, {
        session: input.session,
        employeeId: input.employeeId,
        runId: input.runId,
        ticketId: input.ticketId,
      }),
      type: 'runtime.checkout.conflict',
      status: 'blocked',
      message: `Ticket ${input.ticketId} is already checked out.`,
      conflictingCheckoutId: claim.conflictingCheckout.id,
      conflictingEmployeeId: claim.conflictingCheckout.employeeId,
    });
    throw new Error(`benchmark checkout conflict for ${input.ticketId}`);
  }

  emitRuntimeEvent(context, {
    ...auditContext(context, {
      session: input.session,
      employeeId: input.employeeId,
      runId: input.runId,
      ticketId: input.ticketId,
      checkoutId: claim.checkout.id,
    }),
    type: 'runtime.checkout.claimed',
    status: 'working',
    message: `Benchmark checkout ${claim.outcome}.`,
  });
  return claim.checkout;
}

export function recordRuntimeArtifact(
  context: AutonomyBenchmarkScenarioContext,
  input: {
    session: RuntimeSession;
    runId: string;
    ticketId: string;
    outputText: string;
    usage: RuntimeAuditUsageDelta;
  },
): boolean {
  emitExecutionEvent(context, {
    type: 'runtime.execution.output',
    session: input.session,
    runId: input.runId,
    ticketId: input.ticketId,
    status: 'working',
    message: 'Benchmark runtime produced output.',
    usage: input.usage,
  });
  const artifact = context.runtimeAuditNormalizer.recordArtifact({
    ...auditContext(context, {
      session: input.session,
      runId: input.runId,
      ticketId: input.ticketId,
    }),
    outputText: input.outputText,
    usage: input.usage,
    createdAt: context.now(),
  });
  return artifact !== null;
}

export function finishRun(
  context: AutonomyBenchmarkScenarioContext,
  runId: string,
  input: {
    status: RunStatus;
    promptTokens?: number;
    completionTokens?: number;
    latencyMs: number;
    costUsd?: string;
    error?: string | null;
  },
): void {
  context.finishRun(runId, {
    status: input.status,
    promptTokens: input.promptTokens ?? 0,
    completionTokens: input.completionTokens ?? 0,
    latencyMs: input.latencyMs,
    costUsd: input.costUsd ?? '0.000000',
    error: input.error ?? null,
  });
}

export function completeSession(
  context: AutonomyBenchmarkScenarioContext,
  input: {
    session: RuntimeSession;
    checkoutId?: string | null;
    checkoutStatus?: Exclude<TicketCheckoutStatus, 'active'>;
    releaseReason?: string;
    now?: number;
  },
): void {
  const completedAt = input.now ?? context.now();
  if (input.checkoutId) {
    context.ticketCheckoutsRepo.release({
      checkoutId: input.checkoutId,
      status: input.checkoutStatus ?? 'completed',
      releaseReason: input.releaseReason ?? 'benchmark scenario completed',
      now: completedAt,
    });
  }
  context.runtimeSessionService.end(input.session.id, { status: 'ended', now: completedAt });
}
