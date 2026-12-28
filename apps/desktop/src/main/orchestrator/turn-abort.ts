/** Why a turn ends, or never starts, because the app closes and not because someone stopped it. */
export class AppClosingError extends Error {
  constructor(message = 'The app closed before this reply was finished.') {
    super(message);
    this.name = 'AbortError';
  }
}

/** Why a turn ends that a person stopped before its run began. */
export class TurnStoppedError extends Error {
  constructor() {
    super('Run canceled by user');
    this.name = 'AbortError';
  }
}

/** Whether a turn ended because a person stopped it. */
export function isUserCancelledTurnError(err: unknown): boolean {
  if (err instanceof DOMException) {
    return err.name === 'AbortError';
  }
  if (!(err instanceof Error)) return false;
  return err.message === 'Run canceled by user';
}
