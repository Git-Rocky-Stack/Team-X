/** Queues again what the last session was asked for and had not started. */

import type { GovernanceServices } from './governance-services.js';
import type { Repositories } from './repositories.js';
import { type StartTurnDeps, startTurn } from './start-turn.js';

export interface QueuedTurnsDeps
  extends StartTurnDeps,
    Pick<Repositories, 'turnRequestsRepo'>,
    Pick<GovernanceServices, 'ticketsRepo'> {}

/**
 * Each request keeps the person, the message and the kind of turn it was made
 * with. The orchestrator decides about the rest when the turn's time comes: it
 * goes on holding what a paused workspace had, and gives up what an archived one had.
 */
export function recoverQueuedTurns(deps: QueuedTurnsDeps): void {
  const { turnRequestsRepo, ticketsRepo } = deps;
  for (const request of turnRequestsRepo.list()) {
    const ticket = ticketsRepo.getByThreadId(request.threadId);
    // Closed while the request waited, so there is nothing left to do. A question
    // about a ticket that was closed before still wants its answer.
    if (ticket?.status === 'done' && Number(ticket.closedAt) >= request.createdAt) {
      turnRequestsRepo.remove(request);
    } else {
      startTurn(deps, request);
    }
  }
}
