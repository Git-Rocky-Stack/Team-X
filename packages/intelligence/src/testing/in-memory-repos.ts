/** In-memory stores and a model-free embedder for this package's tests. */

import type { KnowledgeEdge, KnowledgeGraphRepo, KnowledgeNode } from '../knowledge/graph.js';
import type { ExtractedFact, LongTermMemoryRepo } from '../memory/long-term.js';
import type { RagEmbeddingRow, RagRepo } from '../rag/service.js';

export function createInMemoryMemoryRepo(): LongTermMemoryRepo {
  const facts = new Map<string, ExtractedFact>();
  return {
    upsertFact: (fact) => void facts.set(fact.id, fact),
    listFactsByCompany: (companyId) => [...facts.values()].filter((f) => f.companyId === companyId),
  };
}

export function createInMemoryGraphRepo(): KnowledgeGraphRepo & { edges(): KnowledgeEdge[] } {
  const nodes = new Map<string, KnowledgeNode>();
  const edges = new Map<string, KnowledgeEdge>();
  const edgesWhere = (keep: (edge: KnowledgeEdge) => boolean) => [...edges.values()].filter(keep);
  return {
    upsertNode: (node) => void nodes.set(node.id, node),
    getNode: (id) => nodes.get(id) ?? null,
    getNodesByCompany: (companyId) => [...nodes.values()].filter((n) => n.companyId === companyId),
    upsertEdge: (edge) => void edges.set(edge.id, edge),
    getEdgesFromNode: (id) => edgesWhere((e) => e.fromNodeId === id),
    getEdgesToNode: (id) => edgesWhere((e) => e.toNodeId === id),
    getEdgesBetweenNodes: (from, to) =>
      edgesWhere((e) => e.fromNodeId === from && e.toNodeId === to),
    edges: () => [...edges.values()],
  };
}

export function createInMemoryRagRepo(): RagRepo {
  let rows: RagEmbeddingRow[] = [];
  return {
    upsert(input) {
      rows.push({ ...input });
      return input.id;
    },
    deleteBySource(sourceId) {
      const before = rows.length;
      rows = rows.filter((row) => row.sourceId !== sourceId);
      return before - rows.length;
    },
    listByCompany: (companyId) => rows.filter((row) => row.companyId === companyId),
  };
}

export const EMBEDDING_DIMENSION = 16;

/** One unit vector per text, in a direction set by its words: texts that share words are similar. */
export async function embedByWords(texts: string[]): Promise<number[][]> {
  return texts.map((text) => {
    const vector = new Array<number>(EMBEDDING_DIMENSION).fill(0);
    for (const word of text.toLowerCase().split(/\W+/).filter(Boolean)) {
      let hash = 0;
      for (let i = 0; i < word.length; i++) hash = (hash * 31 + word.charCodeAt(i)) | 0;
      const slot = Math.abs(hash) % EMBEDDING_DIMENSION;
      vector[slot] = (vector[slot] ?? 0) + 1;
    }
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
    return vector.map((v) => v / norm);
  });
}
