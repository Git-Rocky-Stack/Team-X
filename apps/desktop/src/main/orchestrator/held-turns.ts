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

/** What the person reads once the workspace is back. */
export const DROPPED_BY_ARCHIVE_MESSAGE =
  'Not answered, because the workspace was archived. Send it again to get an answer.';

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
