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
  error: string;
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
