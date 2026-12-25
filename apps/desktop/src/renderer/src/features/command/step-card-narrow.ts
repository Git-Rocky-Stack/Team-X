/**
 * `AgentStepPayload.data` is `unknown` on the wire. Each reader returns a
 * complete object with empty defaults, so a malformed step still renders.
 * Shapes per kind are documented in `packages/shared-types/src/events.ts`.
 */

function readString(data: unknown, key: string, fallback = ''): string {
  const value = (data as Record<string, unknown> | null | undefined)?.[key];
  return typeof value === 'string' ? value : fallback;
}

export interface TextStepData {
  text: string;
}

/** Shared by `plan` and `answer`. */
export function narrowText(data: unknown): TextStepData {
  return { text: readString(data, 'text') };
}

export interface ToolCallData {
  toolName: string;
  args: Record<string, unknown>;
}

export function narrowToolCall(data: unknown): ToolCallData {
  const args = (data as { args?: unknown } | null | undefined)?.args;
  return {
    toolName: readString(data, 'toolName', 'Unknown tool'),
    args: args && typeof args === 'object' ? (args as Record<string, unknown>) : {},
  };
}

export interface ToolResultData {
  toolName: string;
  result: unknown;
}

export function narrowToolResult(data: unknown): ToolResultData {
  return {
    toolName: readString(data, 'toolName', 'Unknown tool'),
    result: (data as { result?: unknown } | null | undefined)?.result,
  };
}

export interface ErrorStepData {
  reason: string;
  message: string;
}

export function narrowError(data: unknown): ErrorStepData {
  return { reason: readString(data, 'reason', 'unknown'), message: readString(data, 'message') };
}

export interface TicketCreatedData {
  ticketId: string;
  title: string;
  assigneeId: string;
  planId: string;
}

export function narrowTicketCreated(data: unknown): TicketCreatedData {
  return {
    ticketId: readString(data, 'ticketId'),
    title: readString(data, 'title'),
    assigneeId: readString(data, 'assigneeId'),
    planId: readString(data, 'planId'),
  };
}

export interface DelegationMadeData {
  ticketId: string;
  assigneeId: string;
  assigneeName: string;
  planId: string;
}

export function narrowDelegationMade(data: unknown): DelegationMadeData {
  return {
    ticketId: readString(data, 'ticketId'),
    assigneeId: readString(data, 'assigneeId'),
    assigneeName: readString(data, 'assigneeName'),
    planId: readString(data, 'planId'),
  };
}

export interface ReviewPendingData {
  ticketId: string;
  reviewerId: string;
  outcome: string;
  planId: string | null;
}

export function narrowReviewPending(data: unknown): ReviewPendingData {
  return {
    ticketId: readString(data, 'ticketId'),
    reviewerId: readString(data, 'reviewerId'),
    outcome: readString(data, 'outcome'),
    planId: readString(data, 'planId') || null,
  };
}

/** Pretty JSON for the arguments and results a step carries. */
export function stringifyStepValue(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? 'Nothing returned';
  } catch {
    return String(value);
  }
}
