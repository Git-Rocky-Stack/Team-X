/**
 * Enhanced AI: what `search_company_knowledge` finds for the Copilot, and what
 * is remembered of a finished Copilot exchange. Each part follows its switch
 * in Settings, Enhanced AI.
 */

import { type CompanyKnowledgeOptions, createCompanyKnowledgeService } from '@team-x/intelligence';

export interface EnhancedAiFeatureFlags {
  /** Also search for other wordings of a question. */
  queryExpansionEnabled: boolean;
  /** Keep facts from conversations, and use them. */
  longTermMemoryEnabled: boolean;
  /** Use the people, projects and terms that facts name. */
  knowledgeGraphEnabled: boolean;
}

export interface EnhancedAiServiceOptions extends CompanyKnowledgeOptions {
  /** Read on every call, so a changed switch applies at once. */
  features: () => EnhancedAiFeatureFlags;
}

/** Grounding for a question, without an answer: the caller writes that. */
export interface EnhancedAiContext {
  passages: Array<{ sourceType: string; sourceId: string; content: string; similarity: number }>;
  facts: Array<{ fact: string; type: string; confidence: number }>;
  related: Array<{ entity: string; relation: string }>;
}

export interface EnhancedAiService {
  retrieveContext(
    query: string,
    options: { companyId: string; topK?: number; threshold?: number },
  ): Promise<EnhancedAiContext>;

  /** Returns how many facts were stored: none while long-term memory is off. */
  extractAndStoreFacts(
    conversation: string,
    options: { sourceId: string; companyId: string },
  ): Promise<number>;
}

const DEFAULT_TOP_K = 8;
const DEFAULT_THRESHOLD = 0.3;

/** Every row belongs to a company, so a call without one has nothing to read or write. */
function requireCompany(companyId: string, operation: string): void {
  if (typeof companyId !== 'string' || companyId.length === 0) {
    throw new Error(`[enhanced-ai] ${operation}: companyId is required`);
  }
}

export function createEnhancedAiService(options: EnhancedAiServiceOptions): EnhancedAiService {
  const { features } = options;
  const knowledge = createCompanyKnowledgeService(options);

  return {
    async retrieveContext(
      query,
      { companyId, topK = DEFAULT_TOP_K, threshold = DEFAULT_THRESHOLD },
    ) {
      requireCompany(companyId, 'retrieveContext');
      const flags = features();
      const { passages, facts, related } = await knowledge.retrieve(companyId, query, {
        topK,
        threshold,
        expandQuery: flags.queryExpansionEnabled,
        includeFacts: flags.longTermMemoryEnabled,
        includeRelated: flags.knowledgeGraphEnabled,
      });
      return {
        passages: passages.map(({ sourceType, sourceId, contentText, similarity }) => ({
          sourceType,
          sourceId,
          content: contentText,
          similarity,
        })),
        facts: facts.map(({ fact, type, confidence }) => ({ fact, type, confidence })),
        related: related.map((entity) => ({ entity, relation: 'related' })),
      };
    },

    async extractAndStoreFacts(conversation, { companyId, sourceId }) {
      requireCompany(companyId, 'extractAndStoreFacts');
      if (!features().longTermMemoryEnabled) return 0;
      return (await knowledge.extractFacts(companyId, sourceId, conversation)).length;
    },
  };
}
