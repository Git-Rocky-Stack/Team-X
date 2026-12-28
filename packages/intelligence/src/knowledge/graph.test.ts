/**
 * The graph is stored, and every start of the app builds a new service over
 * it: an entity mentioned again must reuse its node and edge, not add more.
 */

import { describe, expect, it, vi } from 'vitest';

import type { ExtractedFact } from '../memory/long-term.js';
import { createInMemoryGraphRepo } from '../testing/in-memory-repos.js';

import { createKnowledgeGraphService } from './graph.js';

function fact(overrides: Partial<ExtractedFact> = {}): ExtractedFact {
  return {
    id: 'fact-1',
    companyId: 'co-1',
    sourceId: 'thread-1',
    fact: 'Dana owns the billing migration',
    type: 'relationship',
    confidence: 0.8,
    entities: ['Dana', 'billing migration'],
    observedAt: 1,
    extractedAt: 1,
    ...overrides,
  };
}

function setUp() {
  const repo = createInMemoryGraphRepo();
  const graph = createKnowledgeGraphService(repo);
  const related = (question: string, maxResults = 10) =>
    graph.findRelated('co-1', question, maxResults).map((node) => node.label);
  return { repo, graph, related };
}

describe('ingestFacts', () => {
  it('reuses the nodes and edges an earlier service stored', () => {
    const { repo, graph } = setUp();
    graph.ingestFacts([fact()]);

    createKnowledgeGraphService(repo).ingestFacts([
      fact({ id: 'fact-2', confidence: 0.95, observedAt: 2 }),
    ]);

    const nodes = repo.getNodesByCompany('co-1');
    expect(nodes.map((n) => n.label)).toEqual([
      'Dana owns the billing migration',
      'Dana',
      'billing migration',
    ]);
    expect(nodes[0]).toMatchObject({ type: 'relationship', factIds: ['fact-1', 'fact-2'] });
    expect(nodes[1]?.type).toBe('entity');
    expect(repo.edges()).toHaveLength(2);
    for (const edge of repo.edges()) {
      expect(edge).toMatchObject({
        fromNodeId: nodes[0]?.id,
        relation: 'related_to',
        factIds: ['fact-1', 'fact-2'],
        weight: 0.95,
        observedAt: 2,
      });
    }
  });

  it('treats an entity label case-insensitively', () => {
    const { repo, graph } = setUp();
    graph.ingestFacts([fact()]);
    graph.ingestFacts([
      fact({ id: 'fact-2', fact: 'dana reviewed the budget', entities: ['dana', 'budget'] }),
    ]);

    expect(
      repo.getNodesByCompany('co-1').filter((n) => n.label.toLowerCase() === 'dana'),
    ).toHaveLength(1);
  });

  it('keeps the same name in two companies apart', () => {
    const { repo, graph } = setUp();
    graph.ingestFacts([fact(), fact({ id: 'fact-2', companyId: 'co-2' })]);

    expect(repo.getNodesByCompany('co-1')).toHaveLength(3);
    expect(repo.getNodesByCompany('co-2')).toHaveLength(3);
  });

  it('reads the company once, however many new entities arrive', () => {
    const { repo, graph } = setUp();
    graph.ingestFacts([fact()]);
    const scan = vi.spyOn(repo, 'getNodesByCompany');

    createKnowledgeGraphService(repo).ingestFacts(
      Array.from({ length: 10 }, (_, i) =>
        fact({ id: `f-${i}`, fact: `Fact number ${i}`, entities: [`entity ${i}`, 'Dana'] }),
      ),
    );

    expect(scan).toHaveBeenCalledTimes(1);
    expect(repo.getNodesByCompany('co-1').filter((n) => n.label === 'Dana')).toHaveLength(1);
  });
});

describe('findRelated', () => {
  it('finds what a question mentions and what is linked to it', () => {
    const { graph, related } = setUp();
    graph.ingestFacts([fact()]);

    expect(related('What is Dana working on this week?')).toEqual([
      'Dana',
      'Dana owns the billing migration',
      'billing migration',
    ]);
  });

  it('stops two links away', () => {
    const { graph, related } = setUp();
    graph.ingestFacts([
      fact(),
      fact({ id: 'fact-2', fact: 'Omar audits it', entities: ['billing migration', 'Omar'] }),
    ]);

    const found = related('What is Dana working on?');
    expect(found).toContain('billing migration');
    expect(found).not.toContain('Omar audits it');
    expect(found).not.toContain('Omar');
  });

  it('puts the longest label a question mentions first, and returns no more than asked', () => {
    const { graph, related } = setUp();
    graph.ingestFacts([fact({ entities: ['billing', 'billing migration'] })]);

    expect(related('How is the billing migration?', 1)).toEqual(['billing migration']);
  });

  it('returns nothing for a question that mentions nothing stored', () => {
    const { graph, related } = setUp();
    graph.ingestFacts([fact()]);

    expect(related('How is the weather?')).toEqual([]);
    expect(related('What is it?')).toEqual([]);
  });

  it('reads special characters in a question as text', () => {
    const { graph, related } = setUp();
    graph.ingestFacts([fact({ fact: 'The C++ build is flaky', entities: ['C++ build'] })]);

    expect(related('Is the C++ build (or C#?) flaky?')).toContain('C++ build');
  });
});
