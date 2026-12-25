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
