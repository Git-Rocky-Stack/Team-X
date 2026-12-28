/** Reorders retrieved passages by how well each one answers the question. */

/** A passage to rank, with the score retrieval gave it. */
export interface RerankCandidate {
  id: string;
  content: string;
  score: number;
}

export interface RerankResult {
  id: string;
  /** Both scores combined, 0 to 1. */
  finalScore: number;
}

/**
 * Scores each document against the query, 0 to 1. A learned cross-encoder,
 * local or behind an API, fits here.
 */
export type CrossEncoderScoreFn = (
  query: string,
  documents: Array<{ id: string; content: string }>,
) => Promise<Array<{ id: string; score: number }>>;

export interface RerankerService {
  /** The candidates, best first. */
  rerank(query: string, candidates: RerankCandidate[]): Promise<RerankResult[]>;
}

const RETRIEVAL_WEIGHT = 0.3;
const RERANK_WEIGHT = 0.7;

/**
 * A lexical-overlap scorer in the cross-encoder slot: it ranks a document by
 * how many of the query's terms it shares, not with a learned model. It is
 * what retrieval uses today (no network, no model cost) and is labelled
 * preview in FEATURE_MATURITY.retrievalReranker.
 */
export function createLexicalCrossEncoder(): CrossEncoderScoreFn {
  return async (query, documents) => {
    const terms = [...new Set(query.toLowerCase().match(/[a-z0-9]+/g) ?? [])];
    return documents.map(({ id, content }) => {
      const text = content.toLowerCase();
      const shared = terms.filter((term) => text.includes(term)).length;
      return { id, score: terms.length > 0 ? shared / terms.length : 0 };
    });
  };
}

export function createRerankerService(scoreFn: CrossEncoderScoreFn): RerankerService {
  return {
    async rerank(query, candidates) {
      const scores = new Map(
        (await scoreFn(query, candidates)).map(({ id, score }) => [id, score]),
      );
      // Scores above 1 are scaled down to 1; scores within the range stay as they are.
      const maxRetrieval = Math.max(...candidates.map((c) => c.score), 1);
      const maxRerank = Math.max(...scores.values(), 1);
      return candidates
        .map(({ id, score }) => ({
          id,
          finalScore:
            (score / maxRetrieval) * RETRIEVAL_WEIGHT +
            ((scores.get(id) ?? 0) / maxRerank) * RERANK_WEIGHT,
        }))
        .sort((a, b) => b.finalScore - a.finalScore);
    },
  };
}
