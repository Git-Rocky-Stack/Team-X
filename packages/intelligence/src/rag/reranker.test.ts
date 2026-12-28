import { describe, expect, it } from 'vitest';

import { createLexicalCrossEncoder, createRerankerService } from './reranker.js';

describe('createLexicalCrossEncoder', () => {
  it('scores a document by the share of the query terms it contains', async () => {
    const scores = await createLexicalCrossEncoder()('release certificate', [
      { id: 'both', content: 'The Release waits for the certificate.' },
      { id: 'one', content: 'The release is late.' },
      { id: 'none', content: 'Lunch is at noon.' },
    ]);
    expect(scores).toEqual([
      { id: 'both', score: 1 },
      { id: 'one', score: 0.5 },
      { id: 'none', score: 0 },
    ]);
  });
});

describe('createRerankerService', () => {
  it('weighs the new score above the retrieval score', async () => {
    const reranker = createRerankerService(createLexicalCrossEncoder());
    const ranked = await reranker.rerank('release certificate', [
      { id: 'near', content: 'Lunch is at noon.', score: 0.9 },
      { id: 'answer', content: 'The release waits for the certificate.', score: 0.5 },
    ]);
    expect(ranked.map((r) => r.id)).toEqual(['answer', 'near']);
    expect(ranked[0]?.finalScore).toBeCloseTo(0.85);
    expect(ranked[1]?.finalScore).toBeCloseTo(0.27);
  });

  it('counts a document the scorer left out as zero', async () => {
    const reranker = createRerankerService(async () => []);
    const ranked = await reranker.rerank('q', [
      { id: 'a', content: 'x', score: 0.4 },
      { id: 'b', content: 'y', score: 0.8 },
    ]);
    expect(ranked.map((r) => r.id)).toEqual(['b', 'a']);
  });
});
