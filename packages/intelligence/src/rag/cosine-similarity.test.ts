import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from './cosine-similarity.js';

describe('cosineSimilarity', () => {
  it('returns 1 for identical vectors', () => {
    expect(cosineSimilarity([1, 0, 0, 0], [1, 0, 0, 0])).toBeCloseTo(1.0, 5);
  });

  it('returns 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0.0, 5);
  });

  it('returns -1 for opposite vectors', () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1.0, 5);
  });

  it('handles non-unit vectors', () => {
    expect(cosineSimilarity([3, 4], [3, 4])).toBeCloseTo(1.0, 5);
  });

  it('scores vectors of different dimensions as no match', () => {
    // Comparing only the shared prefix made [1, 0] a "perfect" match for
    // [1, 0, 0, 0, 9, 9]. Vectors from different embedding spaces have no
    // meaningful cosine.
    expect(cosineSimilarity([1, 0], [1, 0, 0, 0, 9, 9])).toBe(0);
    expect(cosineSimilarity([1, 0, 0, 0], [1, 0])).toBe(0);
  });
});
