/**
 * What a company knows about a question: indexed passages, remembered facts
 * and the people, projects and terms linked to them. It gathers this for a
 * caller that writes its own answer, and learns new facts from conversations.
 */

import { type KnowledgeGraphRepo, createKnowledgeGraphService } from '../knowledge/graph.js';
import { type ExtractedFact, type LongTermMemoryRepo, rankFacts } from '../memory/long-term.js';
import { createQueryExpansionService } from '../rag/query-expansion.js';
import type { RagService, RetrievalHit } from '../rag/service.js';

import { factsFromReply } from './facts-from-reply.js';

export interface CompanyKnowledgeOptions {
  rag: Pick<RagService, 'retrieve'>;
  memoryRepo: LongTermMemoryRepo;
  knowledgeRepo: KnowledgeGraphRepo;
  /** Asks a language model, on behalf of the company the call is for. */
  complete: (prompt: string, context: { companyId: string }) => Promise<string>;
}

export interface RetrieveOptions {
  /** Most passages returned. */
  topK: number;
  /** Least similarity of a passage, 0 to 1. */
  threshold: number;
  /** Also search for other wordings of the question. Costs one model call. */
  expandQuery: boolean;
  includeFacts: boolean;
  includeRelated: boolean;
}

export interface CompanyKnowledge {
  passages: RetrievalHit[];
  facts: ExtractedFact[];
  /** Labels from the knowledge graph. */
  related: string[];
}

export interface CompanyKnowledgeService {
  retrieve(companyId: string, query: string, options: RetrieveOptions): Promise<CompanyKnowledge>;
  /** Stores the facts found in `text`, and returns them. */
  extractFacts(companyId: string, sourceId: string, text: string): Promise<ExtractedFact[]>;
}

/** Most wordings of one question searched for. Each costs an embedding call and a ranking pass. */
const MAX_WORDINGS = 4;
const MAX_FACTS = 10;
const MAX_RELATED = 10;

function extractionPrompt(text: string): string {
  return `
Extract key facts from this text.
Focus on: status updates, decisions, relationships, preferences.

Text:
${text}

Respond with JSON array:
[
  {
    "fact": "string",
    "type": "status|decision|relationship|preference",
    "confidence": 0.0-1.0,
    "entities": ["related entities"]
  }
]
          `;
}

export function createCompanyKnowledgeService(
  options: CompanyKnowledgeOptions,
): CompanyKnowledgeService {
  const { rag, memoryRepo, complete } = options;
  const graph = createKnowledgeGraphService(options.knowledgeRepo);

  /**
   * Passages for the question and its other wordings, each once, ranked by
   * its best weighted score. `similarity` stays the raw cosine of that match,
   * so the threshold keeps its meaning.
   */
  async function searchAllWordings(
    companyId: string,
    query: string,
    topK: number,
    threshold: number,
  ): Promise<RetrievalHit[]> {
    const expansion = createQueryExpansionService({
      complete: (prompt) => complete(prompt, { companyId }),
    });
    const { expansions, weights } = await expansion.expand(query, { companyId });
    const perWording = await Promise.all(
      expansions
        .slice(0, MAX_WORDINGS)
        .map((wording) => rag.retrieve({ companyId, query: wording, topK, threshold })),
    );
    const best = new Map<string, { hit: RetrievalHit; score: number }>();
    for (const [i, hits] of perWording.entries()) {
      for (const hit of hits) {
        const key = `${hit.sourceId}#${hit.chunkIndex}`;
        const score = hit.similarity * (weights[i] ?? 1);
        const prior = best.get(key);
        if (!prior || score > prior.score) best.set(key, { hit, score });
      }
    }
    return [...best.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map(({ hit }) => hit);
  }

  return {
    async retrieve(companyId, query, { topK, threshold, ...include }) {
      const passages = include.expandQuery
        ? await searchAllWordings(companyId, query, topK, threshold)
        : await rag.retrieve({ companyId, query, topK, threshold });
      return {
        passages,
        facts: include.includeFacts
          ? rankFacts(memoryRepo.listFactsByCompany(companyId), query).slice(0, MAX_FACTS)
          : [],
        related: include.includeRelated
          ? graph.findRelated(companyId, query, MAX_RELATED).map((node) => node.label)
          : [],
      };
    },

    async extractFacts(companyId, sourceId, text) {
      const reply = await complete(extractionPrompt(text), { companyId });
      const facts = factsFromReply(reply, { companyId, sourceId });
      for (const fact of facts) memoryRepo.upsertFact(fact);
      graph.ingestFacts(facts);
      return facts;
    },
  };
}
