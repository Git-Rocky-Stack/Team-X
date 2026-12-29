import { APP_CLOSED_ERROR, STOPPED_BY_PERSON_ERROR } from '@team-x/shared-types';

/** Why a turn ends, or never starts, because the app closes and not because someone stopped it. */
export class AppClosingError extends Error {
  constructor(message = APP_CLOSED_ERROR) {
    super(message);
    this.name = 'AbortError';
  }
}

/** Why a turn ends that a person stopped. */
export class TurnStoppedError extends Error {
  constructor() {
    super(STOPPED_BY_PERSON_ERROR);
    this.name = 'AbortError';
  }
}

/** Why a turn ends at one of its time limits. The tools are those that took the time, if any did. */
export class TimeUpError extends Error {
  constructor(
    message: string,
    readonly toolsAtWork: readonly string[] = [],
  ) {
    super(message);
    this.name = 'TimeoutError';
  }
}

/**
 * Whether a turn ended because a person stopped it. Providers and runtimes use the same words, and
 * the same error names, for a connection or a program that broke, so only the class decides.
 */
export function isUserCancelledTurnError(err: unknown): boolean {
  return err instanceof TurnStoppedError;
}

/** Whether a call was ended by a person or by the app closing. All else that ends one is a failure. */
export function isStop(reason: unknown): boolean {
  return reason instanceof TurnStoppedError || reason instanceof AppClosingError;
}
