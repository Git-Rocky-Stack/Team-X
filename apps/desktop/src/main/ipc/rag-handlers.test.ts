import { describe, expect, it, vi } from 'vitest';

import { type RagHandlersDeps, buildRagHandlers } from './rag-handlers.js';

function makeDeps(overrides: Partial<RagHandlersDeps> = {}): RagHandlersDeps {
  return {
    embeddingsRepo: {
      countByCompany: vi.fn(() => 42),
      listByCompany: vi.fn(() => [{ createdAt: 100 }, { createdAt: 200 }] as never[]),
    },
    isRagEnabled: () => true,
    problem: () => null,
    deleteAllForCompany: vi.fn(() => 42),
    rebuildSources: vi.fn(async () => ({ scheduled: 10, failed: 0, failureReason: null })),
    ...overrides,
  };
}

describe('rag.stats', () => {
  it('returns count, last ts, enabled state', async () => {
    const deps = makeDeps();
    const handlers = buildRagHandlers(deps);
    const result = await handlers.stats('c1');
    expect(result).toEqual({
      embeddingCount: 42,
      lastIndexedAt: 200,
      enabled: true,
      problem: null,
    });
  });

  it('returns null lastIndexedAt when no rows', async () => {
    const deps = makeDeps({
      embeddingsRepo: {
        countByCompany: vi.fn(() => 0),
        listByCompany: vi.fn(() => []),
      },
    });
    const handlers = buildRagHandlers(deps);
    const result = await handlers.stats('c1');
    expect(result.lastIndexedAt).toBeNull();
  });

  it('surfaces enabled=false when isRagEnabled returns false', async () => {
    const deps = makeDeps({ isRagEnabled: () => false });
    const handlers = buildRagHandlers(deps);
    const result = await handlers.stats('c1');
    expect(result.enabled).toBe(false);
  });
});

describe('rag.rebuildAll', () => {
  it('rebuilds without wiping the index first, and passes the counts on', async () => {
    const result = { scheduled: 8, failed: 2, failureReason: 'The text is too long.' };
    const deps = makeDeps({ rebuildSources: vi.fn(async () => result) });

    expect(await buildRagHandlers(deps).rebuildAll('c1')).toEqual(result);
    expect(deps.rebuildSources).toHaveBeenCalledWith('c1');
    expect(deps.deleteAllForCompany).not.toHaveBeenCalled();
  });

  it('fails when nothing could be indexed, and says why', async () => {
    const deps = makeDeps({
      rebuildSources: vi.fn(async () => ({
        scheduled: 0,
        failed: 3,
        failureReason: 'Could not reach Ollama at http://localhost:11434.',
      })),
    });

    await expect(buildRagHandlers(deps).rebuildAll('c1')).rejects.toThrow(
      'The index was not rebuilt; the old one is still in use. Could not reach Ollama at http://localhost:11434.',
    );
  });
});

describe('rag.deleteForCompany', () => {
  it('returns the delete count', async () => {
    const deps = makeDeps();
    const handlers = buildRagHandlers(deps);
    const result = await handlers.deleteForCompany('c1');
    expect(result.deleted).toBe(42);
  });
});
