import type { ExtractedFact, KnowledgeEdge, KnowledgeNode } from '@team-x/intelligence';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type TestDbHandle, makeTestDb } from '../test-helpers.js';

import { createCompaniesRepo } from './companies.js';
import { createEnhancedAiKnowledgeRepo, createEnhancedAiMemoryRepo } from './enhanced-ai-memory.js';

let ctx: TestDbHandle;
let companyId: string;
let otherCompanyId: string;

beforeEach(async () => {
  ctx = await makeTestDb();
  const companies = createCompaniesRepo(ctx.db);
  companyId = companies.create({ name: 'A', slug: 'a' });
  otherCompanyId = companies.create({ name: 'B', slug: 'b' });
});

afterEach(() => {
  ctx.close();
});

function fact(overrides: Partial<ExtractedFact> = {}): ExtractedFact {
  return {
    id: 'f1',
    companyId,
    sourceId: 's1',
    fact: 'Dana owns the billing migration',
    type: 'relationship',
    confidence: 0.9,
    entities: ['Dana', 'billing migration'],
    observedAt: 1,
    extractedAt: 1,
    ...overrides,
  };
}

function node(id: string, label: string, overrides: Partial<KnowledgeNode> = {}): KnowledgeNode {
  return {
    id,
    companyId,
    type: 'entity',
    label,
    factIds: ['f1'],
    createdAt: 1,
    updatedAt: 1,
    metadata: { sourceId: 's1' },
    ...overrides,
  };
}

function edge(id: string, fromNodeId: string, toNodeId: string, weight = 0.5): KnowledgeEdge {
  return {
    id,
    companyId,
    fromNodeId,
    toNodeId,
    relation: 'related_to',
    weight,
    observedAt: 1,
    factIds: ['f1'],
    metadata: { sourceId: 's1' },
  };
}

describe('facts', () => {
  it('returns a fact as stored, and replaces it on upsert', () => {
    const memory = createEnhancedAiMemoryRepo(ctx.db);
    memory.upsertFact(fact());
    memory.upsertFact(fact({ confidence: 0.4 }));

    expect(createEnhancedAiMemoryRepo(ctx.db).listFactsByCompany(companyId)).toEqual([
      fact({ confidence: 0.4 }),
    ]);
  });

  it('lists only the facts of the company asked for', () => {
    const memory = createEnhancedAiMemoryRepo(ctx.db);
    memory.upsertFact(fact());
    memory.upsertFact(fact({ id: 'f2', companyId: otherCompanyId }));

    expect(memory.listFactsByCompany(companyId).map((f) => f.id)).toEqual(['f1']);
    expect(memory.listFactsByCompany(otherCompanyId).map((f) => f.id)).toEqual(['f2']);
  });
});

describe('graph', () => {
  it('returns a node as stored, and replaces it on upsert', () => {
    const graph = createEnhancedAiKnowledgeRepo(ctx.db);
    graph.upsertNode(node('n1', 'Dana'));
    graph.upsertNode(node('n1', 'Dana', { factIds: ['f1', 'f2'], updatedAt: 2 }));
    graph.upsertNode(node('n2', 'Omar', { companyId: otherCompanyId }));

    const stored = node('n1', 'Dana', { factIds: ['f1', 'f2'], updatedAt: 2 });
    expect(graph.getNode('n1')).toEqual(stored);
    expect(graph.getNodesByCompany(companyId)).toEqual([stored]);
    expect(graph.getNode('missing')).toBeNull();
  });

  it('finds edges from either end and between two nodes, oldest first', () => {
    const graph = createEnhancedAiKnowledgeRepo(ctx.db);
    for (const id of ['a', 'b', 'c']) graph.upsertNode(node(id, id));
    graph.upsertEdge(edge('e2', 'a', 'b'));
    graph.upsertEdge(edge('e1', 'a', 'c'));
    graph.upsertEdge(edge('e3', 'b', 'c'));
    graph.upsertEdge(edge('e2', 'a', 'b', 0.9));

    expect(graph.getEdgesFromNode('a')).toEqual([edge('e2', 'a', 'b', 0.9), edge('e1', 'a', 'c')]);
    expect(graph.getEdgesToNode('c').map((e) => e.id)).toEqual(['e1', 'e3']);
    expect(graph.getEdgesBetweenNodes('a', 'b').map((e) => e.id)).toEqual(['e2']);
    expect(graph.getEdgesBetweenNodes('b', 'a')).toEqual([]);
  });
});

it('forgets a company when it is deleted', () => {
  const memory = createEnhancedAiMemoryRepo(ctx.db);
  const graph = createEnhancedAiKnowledgeRepo(ctx.db);
  memory.upsertFact(fact());
  graph.upsertNode(node('a', 'a'));
  graph.upsertNode(node('b', 'b'));
  graph.upsertEdge(edge('e1', 'a', 'b'));

  createCompaniesRepo(ctx.db).delete(companyId);

  expect(memory.listFactsByCompany(companyId)).toEqual([]);
  expect(graph.getNodesByCompany(companyId)).toEqual([]);
  expect(graph.getEdgesFromNode('a')).toEqual([]);
});
