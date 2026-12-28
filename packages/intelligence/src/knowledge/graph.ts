/**
 * Knowledge graph: the people, projects and terms that facts name, linked
 * across threads.
 */

import type { ExtractedFact, FactType } from '../memory/long-term.js';
import { significantTerms } from '../memory/terms.js';

/** What a node stands for. */
export type NodeType =
  | 'entity'
  | 'concept'
  | 'event'
  | 'status'
  | 'relationship'
  | 'decision'
  | 'preference'
  | 'metric';

/** How a fact relates to an entity it names. */
export type RelationType =
  | 'related_to'
  | 'prefers'
  | 'has_status'
  | 'decided'
  | 'mentions'
  | 'has_metric'
  | 'requires';

/** A fact or an entity. */
export interface KnowledgeNode {
  id: string;
  companyId: string;
  type: NodeType;
  label: string;
  /** The facts behind it. */
  factIds: string[];
  createdAt: number;
  updatedAt: number;
  metadata?: { sourceId?: string; [key: string]: unknown };
}

/** A link from a fact to an entity it names. */
export interface KnowledgeEdge {
  id: string;
  companyId: string;
  fromNodeId: string;
  toNodeId: string;
  relation: RelationType;
  /** Confidence, 0 to 1. */
  weight: number;
  observedAt: number;
  /** The facts behind it. */
  factIds: string[];
  metadata?: { sourceId?: string; [key: string]: unknown };
}

/** Where the graph is kept. */
export interface KnowledgeGraphRepo {
  upsertNode(node: KnowledgeNode): void;
  getNode(id: string): KnowledgeNode | null;
  getNodesByCompany(companyId: string): KnowledgeNode[];
  upsertEdge(edge: KnowledgeEdge): void;
  getEdgesFromNode(nodeId: string): KnowledgeEdge[];
  getEdgesToNode(nodeId: string): KnowledgeEdge[];
  getEdgesBetweenNodes(fromId: string, toId: string): KnowledgeEdge[];
}

export interface KnowledgeGraphService {
  /** Adds facts, and the entities they name, to the graph. */
  ingestFacts(facts: readonly ExtractedFact[]): void;
  /** The nodes a question mentions and their neighbours up to two links away. */
  findRelated(companyId: string, question: string, maxResults: number): KnowledgeNode[];
}

const MAX_DEPTH = 2;

const NODE_TYPES: Record<FactType, NodeType> = {
  preference: 'preference',
  status: 'status',
  decision: 'decision',
  relationship: 'relationship',
  event: 'event',
  metric: 'metric',
  procedure: 'concept',
  custom: 'concept',
};

const RELATIONS: Record<FactType, RelationType> = {
  preference: 'prefers',
  status: 'has_status',
  decision: 'decided',
  relationship: 'related_to',
  event: 'mentions',
  metric: 'has_metric',
  procedure: 'requires',
  custom: 'related_to',
};

function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

export function createKnowledgeGraphService(repo: KnowledgeGraphRepo): KnowledgeGraphService {
  // Node ids by `companyId:lower(label)`. It starts empty in every process, so
  // the first lookup for a company loads all its stored labels: without that,
  // an entity mentioned after a restart would get a second node, and with one
  // scan per miss, N new entities would read the whole company N times.
  const labelToNodeId = new Map<string, string>();
  const warmedCompanies = new Set<string>();
  const labelKey = (companyId: string, label: string) => `${companyId}:${label.toLowerCase()}`;

  function resolveNode(companyId: string, label: string): KnowledgeNode | null {
    if (!warmedCompanies.has(companyId)) {
      for (const node of repo.getNodesByCompany(companyId)) {
        const key = labelKey(companyId, node.label);
        if (!labelToNodeId.has(key)) labelToNodeId.set(key, node.id);
      }
      warmedCompanies.add(companyId);
    }
    const id = labelToNodeId.get(labelKey(companyId, label));
    return id === undefined ? null : repo.getNode(id);
  }

  function addNode(
    fact: ExtractedFact,
    label: string,
    type: NodeType,
    metadata: KnowledgeNode['metadata'],
  ): KnowledgeNode {
    const now = Date.now();
    const node: KnowledgeNode = {
      id: newId('node'),
      companyId: fact.companyId,
      type,
      label,
      factIds: [fact.id],
      createdAt: now,
      updatedAt: now,
      metadata,
    };
    repo.upsertNode(node);
    labelToNodeId.set(labelKey(fact.companyId, label), node.id);
    return node;
  }

  function factNode(fact: ExtractedFact): KnowledgeNode {
    const existing = resolveNode(fact.companyId, fact.fact);
    if (!existing) {
      const metadata = { sourceId: fact.sourceId, confidence: fact.confidence };
      return addNode(fact, fact.fact, NODE_TYPES[fact.type], metadata);
    }
    if (!existing.factIds.includes(fact.id)) {
      existing.factIds.push(fact.id);
      existing.updatedAt = Date.now();
      repo.upsertNode(existing);
    }
    return existing;
  }

  /** Links the two, or reinforces the link they have: a repeated fact adds no edge. */
  function link(fact: ExtractedFact, from: KnowledgeNode, to: KnowledgeNode): void {
    const relation = RELATIONS[fact.type];
    const prior = repo.getEdgesBetweenNodes(from.id, to.id).find((e) => e.relation === relation);
    if (prior) {
      if (!prior.factIds.includes(fact.id)) prior.factIds.push(fact.id);
      prior.weight = Math.max(prior.weight, fact.confidence);
      prior.observedAt = Math.max(prior.observedAt, fact.observedAt);
      repo.upsertEdge(prior);
      return;
    }
    repo.upsertEdge({
      id: newId('edge'),
      companyId: fact.companyId,
      fromNodeId: from.id,
      toNodeId: to.id,
      relation,
      weight: fact.confidence,
      observedAt: fact.observedAt,
      factIds: [fact.id],
      metadata: { sourceId: fact.sourceId, context: fact.fact },
    });
  }

  /**
   * Nodes a question mentions: every significant term of the label appears in
   * the question. The label with the most terms comes first.
   */
  function mentionedIn(companyId: string, question: string): KnowledgeNode[] {
    const questionTerms = new Set(significantTerms(question));
    if (questionTerms.size === 0) return [];
    return repo
      .getNodesByCompany(companyId)
      .map((node) => ({ node, terms: significantTerms(node.label) }))
      .filter(({ terms }) => terms.length > 0 && terms.every((t) => questionTerms.has(t)))
      .sort((a, b) => b.terms.length - a.terms.length)
      .map(({ node }) => node);
  }

  /** `start` and what it links to, nearest first. */
  function neighbourhood(start: KnowledgeNode): KnowledgeNode[] {
    const found = new Map([[start.id, start]]);
    let frontier = [start.id];
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const next: string[] = [];
      for (const id of frontier) {
        const linked = [
          ...repo.getEdgesFromNode(id).map((edge) => edge.toNodeId),
          ...repo.getEdgesToNode(id).map((edge) => edge.fromNodeId),
        ];
        for (const linkedId of linked) {
          const node = found.has(linkedId) ? null : repo.getNode(linkedId);
          if (!node) continue;
          found.set(linkedId, node);
          next.push(linkedId);
        }
      }
      frontier = next;
    }
    return [...found.values()];
  }

  return {
    ingestFacts(facts) {
      for (const fact of facts) {
        const node = factNode(fact);
        for (const entity of fact.entities ?? []) {
          const entityNode =
            resolveNode(fact.companyId, entity) ??
            addNode(fact, entity, 'entity', { sourceId: fact.sourceId });
          link(fact, node, entityNode);
        }
      }
    },

    findRelated(companyId, question, maxResults) {
      const related = new Map<string, KnowledgeNode>();
      for (const match of mentionedIn(companyId, question)) {
        for (const node of neighbourhood(match)) related.set(node.id, node);
      }
      return [...related.values()].slice(0, maxResults);
    },
  };
}
