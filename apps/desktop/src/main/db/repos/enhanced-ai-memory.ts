/**
 * Where Enhanced AI keeps what it remembers: facts, and the graph of what they
 * name (migration 0037).
 *
 * `@team-x/intelligence` owns the shape of each object. A row holds the whole
 * object in `data_json`, and has columns only for what is looked up by.
 */

import type {
  ExtractedFact,
  KnowledgeEdge,
  KnowledgeGraphRepo,
  KnowledgeNode,
  LongTermMemoryRepo,
} from '@team-x/intelligence';
import { type SQL, and, eq } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type { Schema } from '../client.js';
import { knowledgeEdges, knowledgeNodes, memoryFacts } from '../schema.js';

type MemoryDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export function createEnhancedAiMemoryRepo<TRunResult>(
  db: MemoryDb<TRunResult>,
): LongTermMemoryRepo {
  return {
    upsertFact(fact) {
      const values = {
        companyId: fact.companyId,
        sourceId: fact.sourceId,
        type: fact.type,
        expiresAt: fact.expiresAt ?? null,
        dataJson: JSON.stringify(fact),
        updatedAt: Date.now(),
      };
      db.insert(memoryFacts)
        .values({ id: fact.id, ...values })
        .onConflictDoUpdate({ target: memoryFacts.id, set: values })
        .run();
    },

    listFactsByCompany(companyId) {
      return db
        .select()
        .from(memoryFacts)
        .where(eq(memoryFacts.companyId, companyId))
        .all()
        .map((row) => JSON.parse(row.dataJson) as ExtractedFact);
    },
  };
}

export function createEnhancedAiKnowledgeRepo<TRunResult>(
  db: MemoryDb<TRunResult>,
): KnowledgeGraphRepo {
  const nodesWhere = (condition: SQL | undefined): KnowledgeNode[] =>
    db
      .select()
      .from(knowledgeNodes)
      .where(condition)
      .all()
      .map((row) => JSON.parse(row.dataJson) as KnowledgeNode);

  const edgesWhere = (condition: SQL | undefined): KnowledgeEdge[] =>
    db
      .select()
      .from(knowledgeEdges)
      .where(condition)
      .all()
      .map((row) => JSON.parse(row.dataJson) as KnowledgeEdge);

  return {
    upsertNode(node) {
      const values = {
        companyId: node.companyId,
        type: node.type,
        label: node.label,
        sourceId: node.metadata?.sourceId ?? null,
        dataJson: JSON.stringify(node),
        updatedAt: Date.now(),
      };
      db.insert(knowledgeNodes)
        .values({ id: node.id, ...values })
        .onConflictDoUpdate({ target: knowledgeNodes.id, set: values })
        .run();
    },

    getNode: (id) => nodesWhere(eq(knowledgeNodes.id, id))[0] ?? null,
    getNodesByCompany: (companyId) => nodesWhere(eq(knowledgeNodes.companyId, companyId)),

    upsertEdge(edge) {
      const values = {
        companyId: edge.companyId,
        fromNodeId: edge.fromNodeId,
        toNodeId: edge.toNodeId,
        sourceId: edge.metadata?.sourceId ?? null,
        dataJson: JSON.stringify(edge),
        updatedAt: Date.now(),
      };
      db.insert(knowledgeEdges)
        .values({ id: edge.id, ...values })
        .onConflictDoUpdate({ target: knowledgeEdges.id, set: values })
        .run();
    },

    getEdgesFromNode: (nodeId) => edgesWhere(eq(knowledgeEdges.fromNodeId, nodeId)),
    getEdgesToNode: (nodeId) => edgesWhere(eq(knowledgeEdges.toNodeId, nodeId)),
    getEdgesBetweenNodes: (fromId, toId) =>
      edgesWhere(and(eq(knowledgeEdges.fromNodeId, fromId), eq(knowledgeEdges.toNodeId, toId))),
  };
}
