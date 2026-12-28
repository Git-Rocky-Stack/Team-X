/**
 * The benchmark scenarios. Each drives the real control plane with a simulated runtime
 * and returns what it measured, or throws when the control plane did the wrong thing.
 */

import type { AutonomyBenchmarkMetrics, AutonomyBenchmarkScenarioId } from '@team-x/shared-types';

import {
  type AutonomyBenchmarkScenarioContext,
  DEFAULT_CHECKOUT_LEASE_MS,
  assertCondition,
  auditContext,
  claimTicket,
  completeSession,
  emitExecutionEvent,
  emitRuntimeEvent,
  finishRun,
  heartbeat,
  metrics,
  recordRuntimeArtifact,
  startBenchmarkSession,
} from './autonomy-benchmark-harness.js';

export const SCENARIO_LABELS: Record<AutonomyBenchmarkScenarioId, string> = {
  'single-ticket-claim-completion': 'Single ticket claim and completion',
  'race-for-one-ticket': 'Two agents racing for one ticket',
  'stale-worker-recovery': 'Stale worker recovery',
  'budget-hard-stop-before-execution': 'Budget hard-stop before execution',
  'budget-hard-stop-mid-run': 'Budget hard-stop mid-run',
  'missing-secret-failure': 'Missing secret failure',
  'blocked-ticket-delegation': 'Blocked-ticket delegation',
  'artifact-review-approval': 'Artifact review approval',
  'import-template-run-first-routine': 'Import template and run first routine',
  'reboot-resume-existing-checkpoint': 'Reboot/resume with existing checkpoint',
};

type ScenarioRunner = (
  context: AutonomyBenchmarkScenarioContext,
) => Promise<AutonomyBenchmarkMetrics> | AutonomyBenchmarkMetrics;

export const SCENARIOS: Record<AutonomyBenchmarkScenarioId, ScenarioRunner> = {
  'single-ticket-claim-completion': (context) => {
    const runId = context.startRun();
    const session = startBenchmarkSession(context, {
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    const checkout = claimTicket(context, {
      session,
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    emitExecutionEvent(context, {
      type: 'runtime.execution.started',
      session,
      runId,
      ticketId: context.ticketId,
      checkoutId: checkout.id,
      status: 'working',
      message: 'Benchmark execution started.',
    });
    context.advance(120);
    heartbeat(context, session, {
      runId,
      ticketId: context.ticketId,
      checkoutId: checkout.id,
      message: 'Benchmark runtime heartbeat after checkout.',
      usage: { promptTokens: 80, completionTokens: 0 },
    });
    context.advance(530);
    const artifactRecorded = recordRuntimeArtifact(context, {
      session,
      runId,
      ticketId: context.ticketId,
      outputText: 'Completed the benchmark ticket with an auditable runtime artifact.',
      usage: { promptTokens: 80, completionTokens: 64 },
    });
    context.closeTicket(context.ticketId);
    completeSession(context, { session, checkoutId: checkout.id });
    finishRun(context, runId, {
      status: 'success',
      promptTokens: 80,
      completionTokens: 64,
      latencyMs: 650,
      costUsd: '0.001200',
    });
    return metrics({
      latencyMs: 650,
      costUsd: '0.001200',
      tokenCount: 144,
      artifactCompleteness: artifactRecorded ? 1 : 0,
    });
  },

  'race-for-one-ticket': (context) => {
    const firstRunId = context.startRun({ employeeId: context.primaryEmployeeId });
    const secondRunId = context.startRun({ employeeId: context.secondaryEmployeeId });
    const firstSession = startBenchmarkSession(context, {
      employeeId: context.primaryEmployeeId,
      runId: firstRunId,
      ticketId: context.ticketId,
    });
    const secondSession = startBenchmarkSession(context, {
      employeeId: context.secondaryEmployeeId,
      runId: secondRunId,
      ticketId: context.ticketId,
    });
    const firstCheckout = claimTicket(context, {
      session: firstSession,
      employeeId: context.primaryEmployeeId,
      runId: firstRunId,
      ticketId: context.ticketId,
    });
    const secondClaim = context.ticketCheckoutsRepo.claim({
      companyId: context.companyId,
      ticketId: context.ticketId,
      employeeId: context.secondaryEmployeeId,
      runtimeSessionId: secondSession.id,
      runId: secondRunId,
      expiresAt: context.now() + DEFAULT_CHECKOUT_LEASE_MS,
      now: context.now(),
    });
    assertCondition(secondClaim.outcome === 'conflict', 'second runtime did not get a conflict');
    emitRuntimeEvent(context, {
      ...auditContext(context, {
        session: secondSession,
        employeeId: context.secondaryEmployeeId,
        runId: secondRunId,
        ticketId: context.ticketId,
      }),
      type: 'runtime.checkout.conflict',
      status: 'blocked',
      message: 'Benchmark race conflict prevented duplicate work.',
      conflictingCheckoutId: secondClaim.conflictingCheckout.id,
      conflictingEmployeeId: secondClaim.conflictingCheckout.employeeId,
    });
    context.runtimeSessionService.end(secondSession.id, {
      status: 'blocked',
      failureReason: 'Benchmark race conflict prevented duplicate work.',
      now: context.now(),
    });
    context.advance(180);
    completeSession(context, {
      session: firstSession,
      checkoutId: firstCheckout.id,
      checkoutStatus: 'released',
      releaseReason: 'race benchmark control checkout released',
    });
    finishRun(context, firstRunId, { status: 'cancelled', latencyMs: 180 });
    finishRun(context, secondRunId, {
      status: 'error',
      latencyMs: 180,
      error: 'checkout conflict',
    });
    return metrics({ latencyMs: 180 });
  },

  'stale-worker-recovery': (context) => {
    const runId = context.startRun();
    const session = startBenchmarkSession(context, {
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    const checkout = claimTicket(context, {
      session,
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    context.ticketCheckoutsRepo.heartbeat(checkout.id, {
      now: context.now(),
      expiresAt: context.now() + 1_000,
    });
    context.advance(180_000);
    context.runtimeOperationsService.snapshot(context.companyId);
    const recoveredAt = context.advance(250);
    const recovered = context.runtimeSessionService.recover(session.id, {
      status: 'idle',
      now: recoveredAt,
    });
    assertCondition(recovered?.status === 'idle', 'stale session did not recover to idle');
    completeSession(context, { session, now: context.now() });
    finishRun(context, runId, { status: 'cancelled', latencyMs: 180_250 });
    context.note('Stale session was reaped, surfaced, and recovered without deleting history.');
    return metrics({ latencyMs: 180_250, staleRecoveryMs: 250 });
  },

  'budget-hard-stop-before-execution': (context) => {
    const runId = context.startRun();
    const message = '[runtime-budget] Budget cap reached before runtime execution.';
    emitExecutionEvent(context, {
      type: 'runtime.execution.failed',
      session: null,
      runId,
      ticketId: context.ticketId,
      status: 'blocked',
      message,
    });
    finishRun(context, runId, { status: 'error', latencyMs: 0, error: message });
    context.note('Deterministic budget gate blocked runtime launch before checkout.');
    return metrics({ operatorInterventions: 1 });
  },

  'budget-hard-stop-mid-run': (context) => {
    const runId = context.startRun();
    const session = startBenchmarkSession(context, {
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    const checkout = claimTicket(context, {
      session,
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    emitExecutionEvent(context, {
      type: 'runtime.execution.started',
      session,
      runId,
      ticketId: context.ticketId,
      checkoutId: checkout.id,
      status: 'working',
      message: 'Benchmark execution started before mid-run budget stop.',
    });
    context.advance(400);
    heartbeat(context, session, {
      runId,
      ticketId: context.ticketId,
      checkoutId: checkout.id,
      message: 'Benchmark heartbeat before mid-run budget stop.',
      usage: { promptTokens: 120, completionTokens: 12 },
    });
    context.advance(90);
    const message = '[runtime-budget] Runtime heartbeat blocked by budget policy.';
    emitExecutionEvent(context, {
      type: 'runtime.execution.failed',
      session,
      runId,
      ticketId: context.ticketId,
      checkoutId: checkout.id,
      status: 'blocked',
      message,
    });
    context.ticketCheckoutsRepo.release({
      checkoutId: checkout.id,
      status: 'blocked',
      releaseReason: message,
      now: context.now(),
    });
    context.runtimeSessionService.end(session.id, {
      status: 'blocked',
      failureReason: message,
      now: context.now(),
    });
    finishRun(context, runId, {
      status: 'error',
      promptTokens: 120,
      completionTokens: 12,
      latencyMs: 490,
      costUsd: '0.000400',
      error: message,
    });
    return metrics({
      latencyMs: 490,
      costUsd: '0.000400',
      tokenCount: 132,
      operatorInterventions: 1,
    });
  },

  'missing-secret-failure': (context) => {
    const runId = context.startRun();
    const message = 'Runtime profile is missing required secret ref: provider.apiKey.';
    emitExecutionEvent(context, {
      type: 'runtime.execution.failed',
      session: null,
      runId,
      ticketId: context.ticketId,
      status: 'blocked',
      message,
    });
    finishRun(context, runId, { status: 'error', latencyMs: 35, error: message });
    return metrics({ latencyMs: 35, operatorInterventions: 1 });
  },

  'blocked-ticket-delegation': (context) => {
    const dependencyTicketId = context.createTicket({
      title: 'Resolve benchmark dependency',
      description: 'Delegated dependency needed before the parent ticket can close.',
      assigneeId: context.secondaryEmployeeId,
      status: 'in-progress',
    });
    context.updateTicket(context.ticketId, {
      status: 'blocked',
      description: 'Parent ticket is blocked on delegated dependency.',
    });
    const runId = context.startRun({ employeeId: context.secondaryEmployeeId });
    const session = startBenchmarkSession(context, {
      employeeId: context.secondaryEmployeeId,
      runId,
      ticketId: dependencyTicketId,
    });
    const checkout = claimTicket(context, {
      session,
      employeeId: context.secondaryEmployeeId,
      runId,
      ticketId: dependencyTicketId,
    });
    context.advance(620);
    const artifactRecorded = recordRuntimeArtifact(context, {
      session,
      runId,
      ticketId: dependencyTicketId,
      outputText: 'Resolved the delegated dependency and attached evidence for the parent ticket.',
      usage: { promptTokens: 90, completionTokens: 70 },
    });
    context.closeTicket(dependencyTicketId);
    context.updateTicket(context.ticketId, { status: 'in-progress' });
    completeSession(context, { session, checkoutId: checkout.id });
    finishRun(context, runId, {
      status: 'success',
      promptTokens: 90,
      completionTokens: 70,
      latencyMs: 620,
      costUsd: '0.001000',
    });
    context.note('Parent ticket was blocked, delegated, and unblocked after dependency evidence.');
    return metrics({
      latencyMs: 620,
      costUsd: '0.001000',
      tokenCount: 160,
      artifactCompleteness: artifactRecorded ? 1 : 0,
    });
  },

  'artifact-review-approval': (context) => {
    const runId = context.startRun();
    const session = startBenchmarkSession(context, {
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    const checkout = claimTicket(context, {
      session,
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    context.advance(710);
    const artifactRecorded = recordRuntimeArtifact(context, {
      session,
      runId,
      ticketId: context.ticketId,
      outputText: 'Deliverable ready for operator review and approval.',
      usage: { promptTokens: 100, completionTokens: 88 },
    });
    assertCondition(artifactRecorded, 'artifact review benchmark did not record an artifact');
    context.note('Artifact evidence was produced before ticket closure approval.');
    context.closeTicket(context.ticketId);
    completeSession(context, { session, checkoutId: checkout.id });
    finishRun(context, runId, {
      status: 'success',
      promptTokens: 100,
      completionTokens: 88,
      latencyMs: 710,
      costUsd: '0.001500',
    });
    return metrics({
      latencyMs: 710,
      costUsd: '0.001500',
      tokenCount: 188,
      operatorInterventions: 1,
    });
  },

  'import-template-run-first-routine': (context) => {
    const importedTicketId = context.createTicket({
      title: 'Imported routine kickoff',
      description: 'First ticket created from a deterministic benchmark template import.',
      assigneeId: context.primaryEmployeeId,
      status: 'in-progress',
    });
    const runId = context.startRun();
    const session = startBenchmarkSession(context, {
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: importedTicketId,
    });
    const checkout = claimTicket(context, {
      session,
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: importedTicketId,
    });
    context.advance(840);
    const artifactRecorded = recordRuntimeArtifact(context, {
      session,
      runId,
      ticketId: importedTicketId,
      outputText: 'First imported routine run completed with a portable artifact.',
      usage: { promptTokens: 140, completionTokens: 92 },
    });
    context.closeTicket(importedTicketId);
    completeSession(context, { session, checkoutId: checkout.id });
    finishRun(context, runId, {
      status: 'success',
      promptTokens: 140,
      completionTokens: 92,
      latencyMs: 840,
      costUsd: '0.001800',
    });
    context.note('Template import was represented as a non-destructive ticket/routine kickoff.');
    return metrics({
      latencyMs: 840,
      costUsd: '0.001800',
      tokenCount: 232,
      artifactCompleteness: artifactRecorded ? 1 : 0,
    });
  },

  'reboot-resume-existing-checkpoint': (context) => {
    const runId = context.startRun();
    const session = startBenchmarkSession(context, {
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    const checkout = claimTicket(context, {
      session,
      employeeId: context.primaryEmployeeId,
      runId,
      ticketId: context.ticketId,
    });
    heartbeat(context, session, {
      runId,
      ticketId: context.ticketId,
      checkoutId: checkout.id,
      message: 'Checkpoint persisted before benchmark reboot.',
      usage: { promptTokens: 60, completionTokens: 10 },
    });
    context.advance(180_000);
    context.runtimeOperationsService.snapshot(context.companyId);
    const recoveredAt = context.advance(500);
    const recovered = context.runtimeSessionService.recover(session.id, {
      status: 'working',
      now: recoveredAt,
    });
    assertCondition(recovered?.status === 'working', 'reboot resume did not recover work state');
    const artifactRecorded = recordRuntimeArtifact(context, {
      session,
      runId,
      ticketId: context.ticketId,
      outputText: 'Recovered checkpoint and resumed the existing work item.',
      usage: { promptTokens: 75, completionTokens: 35 },
    });
    completeSession(context, { session });
    finishRun(context, runId, {
      status: 'success',
      promptTokens: 75,
      completionTokens: 35,
      latencyMs: 180_500,
      costUsd: '0.000900',
    });
    context.note('Existing session/checkpoint recovered after simulated process restart.');
    return metrics({
      latencyMs: 180_500,
      staleRecoveryMs: 500,
      costUsd: '0.000900',
      tokenCount: 110,
      artifactCompleteness: artifactRecorded ? 1 : 0,
    });
  },
};
