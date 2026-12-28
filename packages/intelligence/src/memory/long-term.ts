/**
 * Long-term memory: facts kept from conversations, and which of them bear on
 * a question.
 */

import { significantTerms, termOverlap } from './terms.js';

/** What a fact is about. */
export type FactType =
  | 'preference'
  | 'status'
  | 'decision'
  | 'relationship'
  | 'event'
  | 'metric'
  | 'procedure'
  | 'custom';

/** A fact extracted from a conversation. */
export interface ExtractedFact {
  id: string;
  companyId: string;
  /** The conversation it came from. */
  sourceId: string;
  fact: string;
  type: FactType;
  /** How sure the model was, 0 to 1. */
  confidence: number;
  extractedAt: number;
  observedAt: number;
  /** The people, projects and terms it names. */
  entities?: string[];
  /** Not returned after this time. Absent: it never expires. */
  expiresAt?: number;
}

/** Where facts are kept. */
export interface LongTermMemoryRepo {
  upsertFact(fact: ExtractedFact): void;
  listFactsByCompany(companyId: string): ExtractedFact[];
}

const HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;

/** Confidence, halved for every 30 days since the fact was observed. */
function freshness(fact: ExtractedFact, now: number): number {
  const age = Math.max(0, now - fact.observedAt);
  return Math.max(0, Math.min(1, fact.confidence * 0.5 ** (age / HALF_LIFE_MS)));
}

/**
 * The facts that bear on `query`, best first: those that share a term with it,
 * in the text or in the entities, ranked by the share of terms they have in
 * common, weighted by freshness. A query with no significant terms ranks every
 * fact by freshness alone.
 */
export function rankFacts(
  facts: readonly ExtractedFact[],
  query: string,
  now: number = Date.now(),
): ExtractedFact[] {
  const terms = significantTerms(query);
  return facts
    .filter((fact) => fact.expiresAt === undefined || now <= fact.expiresAt)
    .map((fact) => ({
      fact,
      relevance:
        terms.length === 0
          ? 1
          : termOverlap(terms, [fact.fact, ...(fact.entities ?? [])].join(' ')),
    }))
    .filter(({ relevance }) => relevance > 0)
    .map(({ fact, relevance }) => ({ fact, score: relevance * freshness(fact, now) }))
    .sort((a, b) => b.score - a.score)
    .map(({ fact }) => fact);
}
