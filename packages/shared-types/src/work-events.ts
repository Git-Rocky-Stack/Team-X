/** Payloads for turns of work, and for the pauses that hold them back. */

/** Why a workspace is not starting new work. Several can hold at once. */
export const PAUSE_REASONS = ['meeting', 'budget', 'person'] as const;
export type PauseReason = (typeof PAUSE_REASONS)[number];

/** Why one queued turn is waiting: its workspace is paused, or its budget needs a decision. */
export type WorkHoldReason = PauseReason | 'budget-approval';

/** `work.queued`: a turn that cannot start yet. It stays queued and runs when the reason ends. */
export interface WorkQueuedPayload {
  threadId: string;
  employeeId: string;
  /** The message waiting for an answer. */
  messageId: string;
  holdReason: WorkHoldReason;
  /** A sentence for the person: what it waits for and what they can do. */
  message: string;
}

export interface WorkCompletedPayload {
  threadId: string;
  employeeId: string;
  messageId: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  costUsd: number;
}

export interface WorkFailedPayload {
  threadId: string;
  employeeId: string;
  messageId: string;
  /** The run that ended. A turn that was refused before it started has none, nor has the log of v3.6.0 and before. */
  runId?: string;
  error: string;
  /** Someone stopped the turn, or the app closed. Nothing went wrong. */
  stopped?: true;
  /** A pause, a budget or an archived workspace refused the turn. Its employee failed at nothing. */
  heldBack?: true;
}

/** The error of a turn that a person stopped. The log of v3.6.0 and before knows it only by this. */
export const STOPPED_BY_PERSON_ERROR = 'Run canceled by user';
/** The error of a turn that ended because the app closed. */
export const APP_CLOSED_ERROR = 'The app closed before this reply was finished.';

/** Whether a `work.failed` event is about work that was stopped, and not about a failure. */
export function wasWorkStopped({
  stopped,
  error,
}: { stopped?: unknown; error?: unknown }): boolean {
  if (stopped === true) return true;
  // A program that may still be running is named after it.
  return [STOPPED_BY_PERSON_ERROR, APP_CLOSED_ERROR].some(
    (text) => typeof error === 'string' && error.startsWith(text),
  );
}

/** `company.paused`: `reason` was added. `reasons` lists everything that holds now. */
export interface CompanyPausedPayload {
  companyId: string;
  reason: PauseReason;
  reasons: PauseReason[];
}

/** `company.resumed`: `reason` ended. Work starts again only when `reasons` is empty. */
export interface CompanyResumedPayload {
  companyId: string;
  reason: PauseReason;
  reasons: PauseReason[];
}
