/**
 * What the app may use of this package, and nothing else.
 * `public-api.test.ts` pins these names.
 */

// Retrieval
export { chunkText } from './rag/chunker-v2.js';
export { chunkText as chunkTextV1 } from './rag/chunker.js';
export {
  createRagService,
  type RagRepo,
  type RagService,
  type RetrievalHit,
} from './rag/service.js';
export {
  createLexicalCrossEncoder,
  createRerankerService,
  type CrossEncoderScoreFn,
  type RerankerService,
} from './rag/reranker.js';
export {
  createQueryExpansionService,
  type EntityContext,
  type QueryExpansionService,
} from './rag/query-expansion.js';

// What a company knows: passages, remembered facts and the knowledge graph
export {
  createCompanyKnowledgeService,
  type CompanyKnowledgeOptions,
} from './service/company-knowledge.js';
export type { ExtractedFact, LongTermMemoryRepo } from './memory/long-term.js';
export type { KnowledgeEdge, KnowledgeGraphRepo, KnowledgeNode } from './knowledge/graph.js';

// Commands in plain language
export {
  createIntentClassifier,
  DESTRUCTIVE_INTENTS,
  INTENT_NAMES,
  type ClassifyCompleteFn,
  type IntentClassifier,
  type IntentName,
  type IntentResult,
  type NluContext,
} from './nlu/intent-classifier.js';
export { createEntityResolver, type ResolvedEntity } from './nlu/entity-resolver.js';
export {
  createSlotFiller,
  extractEntityId,
  optionsFor,
  REQUIRED_SLOTS,
  tellApart,
  type SlotFiller,
  withDetail,
} from './nlu/slot-filler.js';

// The agentic loop
export { createAgenticLoop, HIDDEN_CHARACTERS } from './loop/loop.js';
export {
  DEFAULT_MAX_ITERATIONS,
  DEFAULT_MAX_STEPS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  type AgenticLoop,
  type LoopCompleteFn,
  type LoopCompleteRequest,
  type LoopErrorReason,
  type LoopMessage,
  type LoopProviderCompletion,
  type LoopProviderToolCall,
  type LoopRun,
  type LoopStatus,
  type LoopStep,
  type Tool,
  type ToolContext,
} from './loop/types.js';
