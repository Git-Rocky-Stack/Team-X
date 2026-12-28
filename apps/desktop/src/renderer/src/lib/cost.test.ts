import { describe, expect, it } from 'vitest';

import { formatCost, formatSpend, unpricedNote } from './cost.js';

describe('formatCost', () => {
  it('never shows a run without a price as free', () => {
    expect(formatCost('0', 'unknown')).toBe('No price');
    expect(formatCost('0.012', 'unknown')).toBe('At least $0.01');
    expect(formatCost('0', 'known')).toBe('$0.00');
    expect(formatCost('0.42', 'estimated')).toBe('About $0.42');
  });
});

describe('formatSpend', () => {
  it('says when a total is only what could be priced', () => {
    expect(formatSpend(1.2, 0)).toBe('$1.20');
    expect(formatSpend(1.2, 2)).toBe('At least $1.20');
    expect(formatSpend(0, 2)).toBe('No price');
  });
});

describe('unpricedNote', () => {
  it('is silent while everything has a price', () => {
    expect(unpricedNote(0)).toBeNull();
  });

  it('says how much is missing, and where it came from', () => {
    expect(unpricedNote(1)).toBe(
      'The cost of 1 run is not fully included, because Team-X has no price for its model.',
    );
    expect(unpricedNote(3, ['llama-x'])).toBe(
      'The cost of 3 runs is not fully included, because Team-X has no price for llama-x.',
    );
    expect(unpricedNote(3, ['a', 'b', 'c', 'd', 'e'])).toMatch(/for a, b, c and 2 more\.$/);
  });
});
