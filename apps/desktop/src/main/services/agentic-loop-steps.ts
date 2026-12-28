/** How a loop step and a finished run look as events and thread messages. */

import type { LoopStatus, LoopStep } from '@team-x/intelligence';
import {
  type AgentStepKind,
  type AgenticCompletedPayload,
  type AgenticFailedPayload,
  STOPPED_BY_PERSON_ERROR,
} from '@team-x/shared-types';

import { AppClosingError } from '../orchestrator/turn-abort.js';

import type { AgenticLoopRunState, AgenticLoopStatus } from './agentic-loop-types.js';

const SUBJECT_MAX_LENGTH = 80;

export const LOOP_STATUS_TO_PUBLIC: Record<LoopStatus, AgenticLoopStatus> = {
  completed: 'completed',
  budget_exhausted: 'budget_exhausted',
  failed: 'failed',
  canceled: 'canceled',
};

export function truncateSubject(text: string, max = SUBJECT_MAX_LENGTH): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

interface StepProjection {
  readonly kind: AgentStepKind;
  readonly data: unknown;
}

export function projectStepBody(step: LoopStep): StepProjection {
  switch (step.kind) {
    case 'plan':
      return { kind: 'plan', data: { text: step.text } };
    case 'tool_call':
      return {
        kind: 'tool_call',
        data: {
          toolCallId: step.toolCallId,
          toolName: step.toolName,
          args: step.args,
        },
      };
    case 'tool_result':
      return {
        kind: 'tool_result',
        data: {
          toolCallId: step.toolCallId,
          toolName: step.toolName,
          result: step.result,
        },
      };
    case 'answer':
      return { kind: 'answer', data: { text: step.text } };
    case 'error':
      return {
        kind: 'error',
        data: { reason: step.reason, message: step.message },
      };
  }
}

interface StepMessage {
  readonly content: string;
  readonly toolCalls?: unknown;
}

export function stepToMessage(step: LoopStep): StepMessage {
  switch (step.kind) {
    case 'plan':
      return { content: `[plan] ${step.text}` };
    case 'tool_call':
      return {
        content: `[tool_call] ${step.toolName}`,
        toolCalls: {
          toolCallId: step.toolCallId,
          toolName: step.toolName,
          args: step.args,
        },
      };
    case 'tool_result':
      return {
        content: `[tool_result] ${step.toolName}`,
        toolCalls: {
          toolCallId: step.toolCallId,
          toolName: step.toolName,
          result: step.result,
        },
      };
    case 'answer':
      return { content: step.text };
    case 'error':
      return {
        content: `[error:${step.reason}] ${step.message}`,
      };
  }
}

/**
 * Format a costUsd float as the `numeric(18,6)` string the runs table
 * expects. Six fractional digits matches the precision guaranteed by
 * `telemetry-core.calcCostUsd` — truncating here would lose sub-cent
 * detail for cheap local runs.
 */
export function formatCostUsd(costUsd: number): string {
  return Number.isFinite(costUsd) ? costUsd.toFixed(6) : '0.000000';
}

const runTotals = (state: AgenticLoopRunState) => ({
  runId: state.runId,
  threadId: state.threadId,
  totalSteps: state.steps.length,
  tokensIn: state.promptTokens,
  tokensOut: state.completionTokens,
  costUsd: state.costUsd,
  durationMs: (state.endedAt ?? state.startedAt) - state.startedAt,
});

export const completedPayload = (state: AgenticLoopRunState): AgenticCompletedPayload => ({
  ...runTotals(state),
  answer: state.answer ?? '',
});

export const failedPayload = (state: AgenticLoopRunState): AgenticFailedPayload => ({
  ...runTotals(state),
  reason: state.errorReason ?? state.status,
  message: state.errorMessage ?? '',
});

export const cancelMessage = (signal: AbortSignal): string =>
  signal.reason instanceof AppClosingError ? signal.reason.message : STOPPED_BY_PERSON_ERROR;
