import { describe, expect, it } from 'vitest';

import { type ExtractedFact, rankFacts } from './long-term.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

function fact(id: string, overrides: Partial<ExtractedFact> = {}): ExtractedFact {
  return {
    id,
    companyId: 'co-1',
    sourceId: 'thread-1',
    fact: `Fact ${id}`,
    type: 'status',
    confidence: 0.8,
    extractedAt: NOW,
    observedAt: NOW,
    ...overrides,
  };
}

const ids = (facts: ExtractedFact[]) => facts.map((f) => f.id);

describe('rankFacts', () => {
  it('returns only facts that share a term with the question', () => {
    const facts = [
      fact('cert', { fact: 'The signing certificate expires on Friday' }),
      fact('billing', { fact: 'Dana owns the billing migration' }),
    ];
    expect(ids(rankFacts(facts, 'when does the signing certificate expire?', NOW))).toEqual([
      'cert',
    ]);
  });

  it('matches a fact by the entities it names', () => {
    const facts = [fact('owner', { fact: 'They own it', entities: ['billing migration'] })];
    expect(ids(rankFacts(facts, 'who runs billing?', NOW))).toEqual(['owner']);
  });

  it('puts the fact with more terms in common first', () => {
    const facts = [
      fact('one', { fact: 'The release is late' }),
      fact('both', { fact: 'The release waits for the certificate' }),
    ];
    expect(ids(rankFacts(facts, 'release certificate', NOW))).toEqual(['both', 'one']);
  });

  it('ranks by freshness when the question has no terms of its own', () => {
    const facts = [
      fact('old', { observedAt: NOW - 60 * DAY }),
      fact('unsure', { confidence: 0.3 }),
      fact('new'),
    ];
    expect(ids(rankFacts(facts, 'what about it?', NOW))).toEqual(['new', 'unsure', 'old']);
  });

  it('halves the weight of a fact every 30 days', () => {
    const facts = [
      fact('month-old', { confidence: 0.9, observedAt: NOW - 30 * DAY }),
      fact('today', { confidence: 0.5 }),
    ];
    expect(ids(rankFacts(facts, 'fact', NOW))).toEqual(['today', 'month-old']);
  });

  it('leaves out a fact that has expired', () => {
    const facts = [fact('gone', { expiresAt: NOW - 1 }), fact('kept', { expiresAt: NOW + 1 })];
    expect(ids(rankFacts(facts, 'fact', NOW))).toEqual(['kept']);
  });
});
