import { describe, expect, it } from 'vitest';

import { APP_CLOSED_ERROR, STOPPED_BY_PERSON_ERROR, wasWorkStopped } from './work-events.js';

describe('wasWorkStopped', () => {
  // Up to v3.6.0 only these words told a stopped turn from a failed one, and the log keeps them.
  it('still reads the words that are in the log', () => {
    expect(STOPPED_BY_PERSON_ERROR).toBe('Run canceled by user');
    expect(APP_CLOSED_ERROR).toBe('The app closed before this reply was finished.');
    for (const error of [
      'Run canceled by user',
      'The app closed before this reply was finished.',
      'Run canceled by user. The command was told to end, but it may still be running.',
    ]) {
      expect(wasWorkStopped({ error }), error).toBe(true);
    }
  });

  it('believes a new event that says so itself, whatever its words are', () => {
    expect(wasWorkStopped({ stopped: true, error: 'Beendet' })).toBe(true);
  });

  it('takes nothing else for a stop', () => {
    for (const error of ['provider timed out before completing reply', 'canceled', '', undefined]) {
      expect(wasWorkStopped({ error }), error).toBe(false);
    }
  });
});
