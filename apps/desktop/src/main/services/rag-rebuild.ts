import type { RagService } from '@team-x/intelligence';
import { EmbeddingError } from '@team-x/provider-router';
import type { EmbeddingSourceType, RagRebuildAllResponse } from '@team-x/shared-types';

import {
  type RagGoalSource,
  type RagProjectSource,
  type RagTicketSource,
  type RagVaultFileSource,
  formatGoalEmbeddingContent,
  formatProjectEmbeddingContent,
  formatTicketEmbeddingContent,
  formatVaultFileEmbeddingContent,
} from './rag-source-content.js';

/** After this many embedding failures in a row the provider is down, not the content bad. */
const MAX_FAILURES_IN_A_ROW = 3;

interface EditableRepo<T> {
  listByCompany(companyId: string): Array<{ id: string }>;
  getById(id: string): T | null;
}

export interface RagRebuildDeps {
  companyId: string;
  service: Pick<RagService, 'indexSource' | 'deleteBySource'>;
  /** Every source the index holds passages for. */
  listIndexedSourceIds(companyId: string): string[];
  threadsRepo: {
    listByCompany(companyId: string): Array<{ id: string }>;
  };
  messagesRepo: {
    listByThread(threadId: string): Array<{ id: string; content: string }>;
  };
  meetingsRepo: {
    listByCompany(companyId: string): Array<{ id: string; minutesMd: string | null }>;
  };
  ticketsRepo: EditableRepo<RagTicketSource>;
  goalsRepo: EditableRepo<RagGoalSource>;
  projectsRepo: EditableRepo<RagProjectSource>;
  vaultRepo: EditableRepo<RagVaultFileSource>;
  logger?: {
    error(msg: string, err: unknown): void;
    warn?(msg: string): void;
  };
}

interface SourceText {
  sourceType: EmbeddingSourceType;
  sourceId: string;
  content: string;
}

function* editableSources<T>(
  sourceType: EmbeddingSourceType,
  companyId: string,
  repo: EditableRepo<T>,
  format: (row: T) => string,
): Generator<SourceText> {
  for (const { id } of repo.listByCompany(companyId)) {
    const row = repo.getById(id);
    if (row) yield { sourceType, sourceId: id, content: format(row) };
  }
}

/**
 * Everything worth indexing. Lazy on purpose: a rebuild takes minutes, and
 * text read at the start could overwrite an edit made meanwhile.
 */
function* companySources(deps: RagRebuildDeps): Generator<SourceText> {
  const { companyId } = deps;
  for (const thread of deps.threadsRepo.listByCompany(companyId)) {
    for (const { id, content } of deps.messagesRepo.listByThread(thread.id)) {
      yield { sourceType: 'message', sourceId: id, content };
    }
  }
  for (const { id, minutesMd } of deps.meetingsRepo.listByCompany(companyId)) {
    yield { sourceType: 'meeting_minutes', sourceId: id, content: minutesMd ?? '' };
  }
  yield* editableSources('ticket', companyId, deps.ticketsRepo, formatTicketEmbeddingContent);
  yield* editableSources('goal', companyId, deps.goalsRepo, formatGoalEmbeddingContent);
  yield* editableSources('project', companyId, deps.projectsRepo, formatProjectEmbeddingContent);
  yield* editableSources('vault_file', companyId, deps.vaultRepo, formatVaultFileEmbeddingContent);
}

/**
 * Indexes every source again, one at a time. Each keeps its old passages
 * until the new ones are stored, so a failure costs nothing; passages of
 * sources that no longer exist go last.
 */
export async function rebuildCompanyRagSources(
  deps: RagRebuildDeps,
): Promise<RagRebuildAllResponse> {
  const { companyId, service, logger } = deps;
  const indexedBefore = deps.listIndexedSourceIds(companyId);
  const current = new Set<string>();
  let scheduled = 0;
  let failed = 0;
  let failuresInARow = 0;
  let failureReason: string | null = null;

  for (const source of companySources(deps)) {
    if (!source.content.trim()) continue;
    current.add(source.sourceId);
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
      failed++;
      continue;
    }
    try {
      await service.indexSource({ companyId, ...source });
      scheduled++;
      failuresInARow = 0;
    } catch (err) {
      failed++;
      failuresInARow = err instanceof EmbeddingError ? failuresInARow + 1 : 0;
      failureReason = err instanceof Error ? err.message : String(err);
      logger?.error(
        `[rag] rebuild: indexSource failed for ${source.sourceType} ${source.sourceId}:`,
        err,
      );
    }
  }

  for (const sourceId of indexedBefore) {
    if (!current.has(sourceId)) service.deleteBySource(sourceId);
  }

  if (failed > 0) {
    logger?.warn?.(
      `[rag] rebuild for company ${companyId}: ${scheduled} succeeded, ${failed} failed`,
    );
  }
  return { scheduled, failed, failureReason };
}
