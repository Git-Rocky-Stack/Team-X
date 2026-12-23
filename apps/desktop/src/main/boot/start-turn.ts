import type { EventBus } from '../orchestrator/event-bus.js';
import type { Orchestrator } from '../orchestrator/index.js';
import { AppClosingError } from '../orchestrator/turn-abort.js';
import { isWorkFailureReported } from '../orchestrator/work-failure-reports.js';

import type { Repositories } from './repositories.js';

export interface StartTurnDeps extends Pick<Repositories, 'messagesRepo'> {
  orchestrator: Pick<Orchestrator, 'enqueueChat'>;
  bus: Pick<EventBus, 'emit'>;
}

export interface TurnRequest {
  companyId: string;
  employeeId: string;
  threadId: string;
  messageId: string;
}

/** Asks an employee to answer a message, without waiting. A turn that cannot start is reported. */
export function startTurn(deps: StartTurnDeps, request: TurnRequest): void {
  const { companyId, employeeId, threadId, messageId } = request;

  function hasReply(): boolean {
    const rows = deps.messagesRepo.listByThread(threadId);
    const asked = rows.find((row) => row.id === messageId);
    return rows.some(
      (row) => row.authorId === employeeId && asked && row.createdAt >= asked.createdAt,
    );
  }

  deps.orchestrator
    .enqueueChat({ threadId, employeeId, userMessageId: messageId })
    .catch((err: unknown) => {
      // A message the app closed on is answered after the next start.
      if (err instanceof AppClosingError) return;
      console.error(`[main] turn failed for thread=${threadId} employee=${employeeId}:`, err);
      // The orchestrator already reported a turn it refused before start.
      if (hasReply() || isWorkFailureReported(err)) return;
      deps.bus.emit({
        type: 'work.failed',
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: {
          threadId,
          employeeId,
          messageId,
          error: err instanceof Error ? err.message : String(err),
        },
      });
    });
}
