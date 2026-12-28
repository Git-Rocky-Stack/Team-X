/**
 * Tells this window that the queue's read state changed. The browser's own
 * `storage` event only reaches other windows, never the one that wrote, so the
 * Queue lamp would otherwise not see items being marked as read.
 */

export const BOARD_QUEUE_READ_STATE_EVENT = 'teamx:board-queue-read-state';

export interface BoardQueueReadStateEventDetail {
  companyId: string;
}

/**
 * Dispatched by BoardMessageQueue after a successful read-state write so
 * same-window listeners re-read localStorage immediately.
 */
export function notifyBoardQueueReadStateChanged(companyId: string): void {
  if (typeof window === 'undefined') return;

  window.dispatchEvent(
    new CustomEvent<BoardQueueReadStateEventDetail>(BOARD_QUEUE_READ_STATE_EVENT, {
      detail: { companyId },
    }),
  );
}
