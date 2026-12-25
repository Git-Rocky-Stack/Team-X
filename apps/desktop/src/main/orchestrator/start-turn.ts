import type { ActorKind, EventType } from '@team-x/shared-types';

import type { MessageRow } from '../db/repos/messages.js';
import type { TurnRequest as QueuedTurn } from '../db/repos/turn-requests.js';

import type { Orchestrator } from './contracts.js';
import { AppClosingError, isUserCancelledTurnError } from './turn-abort.js';
import { isWorkFailureReported } from './work-failure-reports.js';

export interface StartTurnDeps {
  messagesRepo: { listByThread(threadId: string): MessageRow[] };
  orchestrator: Pick<Orchestrator, 'enqueueChat' | 'enqueueAgentReply'>;
  bus?: {
    emit(event: {
      type: EventType;
      companyId: string;
      actorId: string;
      actorKind: ActorKind;
      payload: unknown;
    }): unknown;
  };
}

export interface TurnRequest extends QueuedTurn {
  companyId: string;
}

/** Asks an employee to answer a message, without waiting. A turn that cannot start is reported. */
export function startTurn(deps: StartTurnDeps, request: TurnRequest): void {
  const { kind, companyId, employeeId, threadId, messageId, source } = request;
  const { orchestrator } = deps;

  function hasReply(): boolean {
    const rows = deps.messagesRepo.listByThread(threadId);
    const asked = rows.find((row) => row.id === messageId);
    return rows.some(
      (row) => row.authorId === employeeId && asked && row.createdAt >= asked.createdAt,
    );
  }

  const turn =
    kind === 'chat'
      ? orchestrator.enqueueChat({ threadId, employeeId, userMessageId: messageId, source })
      : orchestrator.enqueueAgentReply({
          threadId,
          employeeId,
          triggerMessageId: messageId,
          source,
        });
  turn.catch((err: unknown) => {
    // A message the app closed on is answered after the next start.
    if (err instanceof AppClosingError || isUserCancelledTurnError(err)) return;
    console.error(`[main] turn failed for thread=${threadId} employee=${employeeId}:`, err);
    // The orchestrator already reported a turn it refused before start.
    if (hasReply() || isWorkFailureReported(err)) return;
    deps.bus?.emit({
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
