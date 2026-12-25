import { describe, expect, it } from 'vitest';

import { runEndReason } from './run-end-reason.js';

describe('runEndReason', () => {
  it('names the limit that ended a run, in the words Settings uses', () => {
    expect(runEndReason('budget_iterations')).toBe('Reached the limit of steps per run');
    expect(runEndReason('budget_tokens')).toBe('Reached the limit of tokens per run');
  });

  it('turns a code it does not know into words', () => {
    expect(runEndReason('disk_full')).toBe('Disk full');
  });
});
