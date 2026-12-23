/** Why a turn ends, or never starts, because the app closes and not because someone stopped it. */
export class AppClosingError extends Error {
  constructor(message = 'The app closed before this reply was finished.') {
    super(message);
    this.name = 'AbortError';
  }
}
