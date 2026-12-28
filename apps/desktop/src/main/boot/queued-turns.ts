/** Queues again what the last session was asked for and had not started. */

import { type StartTurnDeps, startTurn } from '../orchestrator/start-turn.js';

import type { Repositories } from './repositories.js';

export interface QueuedTurnsDeps extends StartTurnDeps, Pick<Repositories, 'turnRequestsRepo'> {}

/**
 * Each request keeps the person, the message and the kind of turn it was made
 * with, and what it was for. The orchestrator decides about the rest when the
 * turn's time comes: it goes on holding what a paused workspace had, and gives up
 * what an archived one had, and what a closed ticket or a cancelled schedule
 * entry no longer needs.
 */
export function recoverQueuedTurns(deps: QueuedTurnsDeps): void {
  for (const request of deps.turnRequestsRepo.list()) startTurn(deps, request);
}
