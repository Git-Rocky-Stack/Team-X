import type { DashboardEvent, TelemetryRecentRunRow } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  formatAgentRunPhase,
  mergeDashboardAgentRuns,
  projectTelemetryRecentRuns,
  reduceDashboardAgentRuns,
} from './agent-runs-projections.js';

function makeEvent(overrides: Partial<DashboardEvent>): DashboardEvent {
  return {
    id: 'evt-1',
    type: 'command.executed',
    companyId: 'co-1',
    actorId: 'user',
    actorKind: 'user',
    payload: {},
    createdAt: 1,
    ...overrides,
  };
}

const PERSISTED_RUN: TelemetryRecentRunRow = {
  runId: 'run-persisted',
  threadId: 'thr-9',
  threadSubject: 'Audit the release train',
  employeeId: 'emp-1',
  employeeName: 'Iris',
  employeeTitle: 'Ops Lead',
  provider: 'openai',
  model: 'gpt-5.4',
  status: 'success',
  error: null,
  promptTokens: 120,
  completionTokens: 80,
  costUsd: '0.012',
  costStatus: 'known',
  toolCallsCount: 2,
  startedAt: 100,
  endedAt: 150,
};

describe('agent-runs-projections', () => {
  it('projects persisted telemetry runs into dashboard cards', () => {
    const projected = projectTelemetryRecentRuns([PERSISTED_RUN]);

    expect(projected).toHaveLength(1);
    expect(projected[0]?.label).toBe('Audit the release train');
    expect(projected[0]?.latestPhase).toBe('completed');
    expect(projected[0]?.status).toBe('completed');
    expect(projected[0]?.durationMs).toBe(50);
  });

  it('creates a labeled run from command.executed and updates it from agent.step', () => {
    const commanded = reduceDashboardAgentRuns(
      [],
      makeEvent({
        type: 'command.executed',
        payload: {
          companyId: 'co-1',
          actorId: 'user',
          intent: 'complex_request',
          entities: {},
          rawText: 'Audit the release gates',
          outcome: 'ok',
          durationMs: 15,
          runId: 'run-1',
          threadId: 'thr-1',
        },
      }),
    );

    const stepped = reduceDashboardAgentRuns(
      commanded,
      makeEvent({
        type: 'agent.step',
        createdAt: 2,
        payload: {
          runId: 'run-1',
          threadId: 'thr-1',
          stepIndex: 0,
          kind: 'plan',
          data: { text: 'Plan' },
          tokensIn: 50,
          tokensOut: 20,
          costUsd: 0.003,
          provider: 'openai',
          model: 'gpt-5.4',
        },
      }),
    );

    expect(stepped).toHaveLength(1);
    expect(stepped[0]?.label).toBe('Audit the release gates');
    expect(stepped[0]?.latestPhase).toBe('plan');
    expect(stepped[0]?.stepCount).toBe(1);
    expect(stepped[0]?.status).toBe('running');
  });

  it('shows a stored error without the tag of the code that raised it', () => {
    const [run] = projectTelemetryRecentRuns([
      { ...PERSISTED_RUN, status: 'error', error: '[external-runtime] HTTP adapter returned 500' },
    ]);

    expect(run?.failureReason).toBe('HTTP adapter returned 500');
  });

  it('latches failed terminal state with a failure reason', () => {
    const failed = reduceDashboardAgentRuns(
      [],
      makeEvent({
        type: 'agentic.failed',
        payload: {
          runId: 'run-2',
          threadId: 'thr-2',
          reason: 'budget_tokens',
          message: 'Token budget exhausted',
          totalSteps: 4,
          tokensIn: 100,
          tokensOut: 200,
          costUsd: 0.02,
          durationMs: 1200,
        },
      }),
    );

    expect(failed[0]?.status).toBe('failed');
    expect(failed[0]?.failureReason).toBe('Reached the limit of tokens per run');
    expect(failed[0]?.latestPhase).toBe('failed');
  });

  it.each([
    ['Run canceled by user', 'Stopped before it finished'],
    [
      'The app closed before this reply was finished.',
      'The app closed before this reply was finished.',
    ],
    [null, 'Stopped before it finished'],
  ])('does not call a stored run that was stopped a failure: %s', (error, reason) => {
    expect(
      projectTelemetryRecentRuns([{ ...PERSISTED_RUN, status: 'cancelled', error }]),
    ).toMatchObject([{ status: 'stopped', latestPhase: 'stopped', failureReason: reason }]);
  });

  it('does not call a live run that was stopped a failure', () => {
    const [run] = reduceDashboardAgentRuns(
      [],
      makeEvent({
        type: 'agentic.failed',
        payload: { runId: 'run-1', threadId: 'thr-1', reason: 'canceled', message: 'x' },
      }),
    );
    expect(run).toMatchObject({
      status: 'stopped',
      latestPhase: 'stopped',
      failureReason: 'Stopped before it finished',
    });
  });

  it('learns from the run history whether a live run had a price', () => {
    const live = reduceDashboardAgentRuns(
      [],
      makeEvent({ type: 'agentic.completed', payload: { runId: 'r', threadId: 't', costUsd: 0 } }),
    );
    expect(live[0]?.costStatus).toBeNull();
    const history = projectTelemetryRecentRuns([
      { runId: 'r', threadId: 't', costUsd: '0', costStatus: 'unknown' } as TelemetryRecentRunRow,
    ]);
    expect(mergeDashboardAgentRuns(history, live)[0]?.costStatus).toBe('unknown');
    expect(mergeDashboardAgentRuns([], live)[0]?.costStatus).toBeNull();
  });

  it('believes the history when it says that a running run has ended', () => {
    const row = { runId: 'r', threadId: 't', costUsd: '0.5', startedAt: 10, endedAt: null };
    const cached = projectTelemetryRecentRuns([
      { ...row, status: 'running' } as TelemetryRecentRunRow,
    ]).map((run) => ({ ...run, stepCount: 3 }));
    const fresh = projectTelemetryRecentRuns([
      { ...row, status: 'success', endedAt: 25 } as TelemetryRecentRunRow,
    ]);
    const [run] = mergeDashboardAgentRuns(fresh, cached);
    expect(run).toMatchObject({ status: 'completed', costUsd: 0.5, stepCount: 3 });
  });

  it('lets live runs override persisted seeds for the same runId', () => {
    const persisted = projectTelemetryRecentRuns([
      {
        runId: 'run-override',
        threadId: 'thr-1',
        threadSubject: 'Persisted label',
        employeeId: 'emp-1',
        employeeName: 'Iris',
        employeeTitle: 'Ops Lead',
        provider: 'openai',
        model: 'gpt-5.4',
        status: 'success',
        error: null,
        promptTokens: 10,
        completionTokens: 12,
        costUsd: '0.004',
        costStatus: 'known',
        toolCallsCount: 0,
        startedAt: 10,
        endedAt: 25,
      } satisfies TelemetryRecentRunRow,
    ]);
    const live = reduceDashboardAgentRuns(
      [],
      makeEvent({
        type: 'agent.step',
        createdAt: 30,
        payload: {
          runId: 'run-override',
          threadId: 'thr-1',
          stepIndex: 1,
          kind: 'tool_call',
          data: { tool: 'search' },
          tokensIn: 44,
          tokensOut: 8,
          costUsd: 0.01,
          provider: 'openai',
          model: 'gpt-5.4',
        },
      }),
    );

    const merged = mergeDashboardAgentRuns(persisted, live);

    expect(merged).toHaveLength(1);
    expect(merged[0]?.latestPhase).toBe('tool_call');
    expect(merged[0]?.status).toBe('running');
    expect(merged[0]?.tokensIn).toBe(44);
  });

  describe('a run that outlasts the ones after it', () => {
    const LONG = { ...PERSISTED_RUN, runId: 'long', status: 'running' as const, endedAt: null };
    const short = (n: number) => ({
      ...PERSISTED_RUN,
      runId: `short-${n}`,
      startedAt: 200 + n,
      endedAt: 210 + n,
    });
    const SHORT = Array.from({ length: 8 }, (_, n) => short(n));
    const ids = (runs: readonly { runId: string }[]) => runs.map((run) => run.runId);

    it('stays in the list, which holds six runs otherwise', () => {
      const projected = projectTelemetryRecentRuns([LONG, ...SHORT]);
      expect(projected).toHaveLength(6);
      expect(ids(projected)).toContain('long');
      expect(projectTelemetryRecentRuns(SHORT)).toHaveLength(6);
    });

    it('stays while the others end one by one', () => {
      let runs = projectTelemetryRecentRuns([LONG]);
      for (let n = 0; n < 8; n++) {
        runs = reduceDashboardAgentRuns(
          runs,
          makeEvent({
            type: 'agentic.completed',
            createdAt: 300 + n,
            payload: { runId: `short-${n}`, threadId: 'thr-1', totalSteps: 1, durationMs: 1 },
          }),
        );
      }
      expect(runs).toHaveLength(6);
      expect(runs.filter((run) => run.status === 'running').map((run) => run.runId)).toEqual([
        'long',
      ]);
    });

    it('is not hidden by other runs in progress', () => {
      const running = SHORT.map((row) => ({ ...row, status: 'running' as const, endedAt: null }));
      expect(projectTelemetryRecentRuns([LONG, ...running, short(9)])).toHaveLength(9);
    });

    it('is over once a newer history no longer has it', () => {
      const shown = projectTelemetryRecentRuns([LONG]);
      expect(ids(mergeDashboardAgentRuns(projectTelemetryRecentRuns(SHORT), shown))).not.toContain(
        'long',
      );
    });

    it('is not over because a history from before its start does not have it', () => {
      const before = projectTelemetryRecentRuns([{ ...short(0), startedAt: 10, endedAt: 20 }]);
      const shown = projectTelemetryRecentRuns([LONG]);
      expect(ids(mergeDashboardAgentRuns(before, shown))).toContain('long');
    });
  });

  it('formats dashboard-facing phase labels', () => {
    expect(formatAgentRunPhase('running')).toBe('Running');
    expect(formatAgentRunPhase('tool_call')).toBe('Tool call');
    expect(formatAgentRunPhase('delegation_made')).toBe('Delegation');
    expect(formatAgentRunPhase('completed')).toBe('Answer');
    expect(formatAgentRunPhase('stopped')).toBe('Stopped');
  });
});
