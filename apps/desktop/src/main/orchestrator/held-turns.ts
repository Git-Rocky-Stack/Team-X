import type { PauseReason, WorkHoldReason } from '@team-x/shared-types';

/** What the person reads while a message waits: what it waits for, and what they can do. */
export function describeHold(reason: WorkHoldReason, employeeName: string): string {
  switch (reason) {
    case 'meeting':
      return `This workspace is in a meeting. ${employeeName} answers when the meeting ends.`;
    case 'budget':
      return `Work is paused because a budget is used up. ${employeeName} answers once you raise the budget or approve more spending in Autonomy.`;
    case 'person':
      return `This workspace is paused. ${employeeName} answers when you resume it.`;
    case 'budget-approval':
      return `${employeeName} waits for your decision about the budget. Approve or deny it in Autonomy, Approvals.`;
  }
}

/** Why a pause, a budget or an archived workspace refused a turn. Its employee failed at nothing. */
export class HeldBackError extends Error {}

/** What the person reads once the workspace is back. */
export const DROPPED_BY_ARCHIVE_MESSAGE =
  'Not answered, because the workspace was archived. Send it again to get an answer.';

/** What the person reads when somebody left before they could answer. */
export const describeDeparture = (employeeName: string) =>
  `Not answered, because ${employeeName} no longer works here.`;

/** What the conversation says below a request that was called off, for the person and the employee. */
export const describeCallOff = (employeeName: string) =>
  `This was called off before ${employeeName} started on it.`;

/** What the person reads when a request could not be written down, and so was not taken on. */
export const NOT_SAVED_MESSAGE =
  'Not answered, because the request could not be saved. Try again in a moment.';

/** Why a turn that cannot wait does not start. */
export function describePause(reason: PauseReason): string {
  switch (reason) {
    case 'meeting':
      return 'This workspace is in a meeting.';
    case 'budget':
      return 'Work is paused because a budget is used up. Raise the budget or approve more spending in Autonomy.';
    case 'person':
      return 'This workspace is paused.';
  }
}
