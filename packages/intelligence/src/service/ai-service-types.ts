/** What the unified AI service is given and what it offers. */

import type { AggregatedMetrics, EvalQuery } from '../eval/index.js';
import type { GraphQueryResult, KnowledgeGraphRepo } from '../knowledge/index.js';
import type { ExecutionPlan } from '../loop/planning.js';
import type { ConversationSummary, ExtractedFact, LongTermMemoryRepo } from '../memory/index.js';
import type { Tracer } from '../observability/index.js';
import type { EmbedTextFn } from '../rag/embeddings.js';
import type { IndexSourceInput, RagRepo, RagService, RetrievalHit } from '../rag/service.js';
import type { StreamChunk } from '../streaming/index.js';

/**
 * AI service configuration.
 */
export interface AiServiceConfig {
  /** Embedding configuration — caller wires their provider via embedText. */
  embedding: {
    embedText: EmbedTextFn;
    dimension: number;
  };

  /** RAG configuration */
  rag?: {
    /**
     * Storage repo for embeddings. Required to enable RAG retrieval/indexing.
     * If omitted, RAG-dependent methods (index, query, queryStream, evaluate)
     * will throw at call time.
     */
    repo?: RagRepo;
    /**
     * An existing RAG service to retrieve and index through, instead of
     * building a second one over `repo`. A second instance carries its own
     * query cache that writes through the first never invalidate, so content
     * indexed elsewhere stays invisible for the cache TTL.
     */
    service?: RagService;
    topK?: number;
    threshold?: number;
    cacheTtl?: number;
    enableExpansion?: boolean;
  };

  /** Memory configuration */
  memory?: {
    /**
     * Storage for extracted facts and summaries. Defaults to an in-memory
     * store, which forgets everything when the process exits — pass a
     * persistent repo for memory that is actually long-term.
     */
    repo?: LongTermMemoryRepo;
    summarizationTrigger?: {
      minMessages?: number;
      maxMessages?: number;
      minTimeSpan?: number;
    };
    factExtraction?: {
      /** Extracted facts below this confidence (0-1) are dropped. Default 0.7. */
      minConfidence?: number;
    };
  };

  /** Knowledge graph configuration */
  knowledge?: {
    /** Storage for graph nodes and edges. Defaults to an in-memory store. */
    repo?: KnowledgeGraphRepo;
  };

  /** Planning configuration */
  planning?: {
    enablePlanning?: boolean;
    /**
     * Minimum query length (characters) before a query is planned when the
     * caller does not pass `usePlan` itself. Default 0: plan every query.
     */
    planningThreshold?: number;
  };

  /** Observability configuration */
  observability?: {
    enableTracing?: boolean;
    /** Probability (0-1) that a query's trace is recorded. Default 1. */
    traceSampleRate?: number;
  };

  /** LLM for summarization/fact extraction */
  llm?: {
    model: string;
    provider: string;
    complete: (prompt: string) => Promise<string>;
  };
}

/**
 * Query result with context.
 */
export interface QueryResult {
  /** Answer text */
  answer: string;

  /** Relevant retrieved chunks */
  context: RetrievalHit[];

  /** Facts used in answer */
  facts: ExtractedFact[];

  /** Related entities from knowledge graph */
  related: Array<{ entity: string; relation: string }>;

  /** Execution plan (if planning was used) */
  plan?: ExecutionPlan;

  /** Trace ID for observability */
  traceId?: string;

  /** Generation timestamp */
  timestamp: number;

  /** Generation latency (ms) */
  latencyMs: number;
}

/**
 * Streaming query result.
 */
export interface StreamingQueryResult {
  /** Stream of answer chunks */
  stream: AsyncGenerator<StreamChunk>;

  /** Final result (available after stream completes) */
  result: Promise<QueryResult>;
}

/**
 * Service statistics.
 */
export interface ServiceStats {
  /** RAG statistics */
  rag: {
    totalRetrievals: number;
    cacheHitRate: number;
    avgLatencyMs: number;
  };

  /** Memory statistics */
  memory: {
    totalFacts: number;
    totalSummaries: number;
    avgFreshness: number;
  };

  /** Knowledge graph statistics */
  knowledge: {
    totalNodes: number;
    totalEdges: number;
    connectedComponents: number;
  };

  /** Planning statistics */
  planning: {
    plansCreated: number;
    plansExecuted: number;
    avgStepsPerPlan: number;
  };

  /** Observability statistics */
  observability: {
    activeTraces: number;
    totalSpans: number;
  };
}

/**
 * Grounding for a question, without an answer. See `AiService.retrieve`.
 */
export interface RetrieveResult {
  /** Retrieved passages, best first. */
  context: RetrievalHit[];
  /** Remembered facts that bear on the question, most relevant first. */
  facts: ExtractedFact[];
  /** Knowledge-graph entities the question mentions, and their neighbours. */
  related: Array<{ entity: string; relation: string }>;
}

/**
 * Main AI service interface.
 */
export interface AiService {
  /**
   * Initialize the service.
   */
  initialize(): Promise<void>;

  /**
   * Query the AI with streaming response.
   */
  queryStream(
    companyId: string,
    query: string,
    options?: {
      topK?: number;
      threshold?: number;
      usePlan?: boolean;
      includeRelated?: boolean;
    },
  ): StreamingQueryResult;

  /**
   * Query the AI (non-streaming).
   */
  query(
    companyId: string,
    query: string,
    options?: {
      topK?: number;
      threshold?: number;
      usePlan?: boolean;
      includeRelated?: boolean;
    },
  ): Promise<QueryResult>;

  /**
   * Assemble the grounding for a question — retrieved passages (after query
   * expansion, when enabled), relevant remembered facts and knowledge-graph
   * entities — without generating an answer.
   *
   * For callers that already own a model, such as an agent loop that should
   * compose its own reply: `query` would spend a second model call on an
   * answer the caller discards.
   */
  retrieve(
    companyId: string,
    query: string,
    options?: {
      topK?: number;
      threshold?: number;
      /** Include remembered facts. Default true; empty when memory is off. */
      includeFacts?: boolean;
      maxFacts?: number;
      /** Include knowledge-graph entities. Default true; empty when the graph is off. */
      includeRelated?: boolean;
      maxRelated?: number;
    },
  ): Promise<RetrieveResult>;

  /**
   * Index content for retrieval.
   */
  index(input: IndexSourceInput): Promise<number>;

  /**
   * Extract facts from text.
   */
  extractFacts(companyId: string, sourceId: string, text: string): Promise<ExtractedFact[]>;

  /**
   * Retrieve relevant facts.
   */
  retrieveFacts(
    companyId: string,
    query: string,
    options?: {
      maxResults?: number;
      types?: string[];
    },
  ): ExtractedFact[];

  /**
   * Create conversation summary.
   */
  summarize(
    companyId: string,
    sourceId: string,
    conversation: string,
    context?: {
      title?: string;
      messageCount?: number;
      conversationStart?: number;
      conversationEnd?: number;
    },
  ): Promise<ConversationSummary>;

  /**
   * Query knowledge graph.
   */
  queryKnowledge(
    companyId: string,
    query: string,
    options?: { maxResults?: number; maxDepth?: number },
  ): GraphQueryResult;

  /**
   * Find path between entities.
   */
  findEntityPath(
    companyId: string,
    fromEntity: string,
    toEntity: string,
    maxHops?: number,
  ): { path: string[]; edges: unknown[] } | null;

  /**
   * Run retrieval evaluation over a caller-supplied, labelled query set.
   */
  evaluate(dataset: EvalQuery[]): Promise<AggregatedMetrics>;

  /**
   * Get service statistics.
   */
  getStats(companyId?: string): ServiceStats;

  /**
   * Shutdown the service.
   */
  shutdown(): Promise<void>;

  /**
   * Get underlying RAG service (for advanced usage).
   */
  getRagService(): RagService | null;

  /**
   * Get tracer (for observability).
   */
  getTracer(): Tracer | null;
}
