import { describe, expect, it, vi } from 'vitest';
import type { EmbedTextFn } from './embeddings.js';
import {
  type RagEmbeddingRow,
  type RagRepo,
  type RagUpsertInput,
  createRagService,
} from './service.js';

const fakeEmbed: EmbedTextFn = async (texts) =>
  texts.map((t) => [t.length % 10, (t.charCodeAt(0) || 0) % 10, 1, 0]);

function makeFakeRepo(): RagRepo & { rows: Map<string, RagEmbeddingRow[]> } {
  const rows = new Map<string, RagEmbeddingRow[]>();
  return {
    rows,
    upsert(row: RagUpsertInput): string {
      const list = rows.get(row.companyId) ?? [];
      list.push(row as RagEmbeddingRow);
      rows.set(row.companyId, list);
      return row.id;
    },
    deleteBySource(sourceId: string): number {
      let removed = 0;
      for (const [cid, list] of rows.entries()) {
        const filtered = list.filter((r) => r.sourceId !== sourceId);
        removed += list.length - filtered.length;
        rows.set(cid, filtered);
      }
      return removed;
    },
    listByCompany(companyId: string): RagEmbeddingRow[] {
      return rows.get(companyId) ?? [];
    },
  };
}

describe('RagService.indexSource', () => {
  it('chunks, embeds and upserts a document', async () => {
    const repo = makeFakeRepo();
    const svc = createRagService({
      embedText: fakeEmbed,
      dimension: 4,
      repo,
      chunker: { maxTokens: 64, overlapTokens: 8 },
    });
    await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 'm1',
      content: 'Hello world. This is a message.',
    });
    expect(repo.listByCompany('c1').length).toBeGreaterThan(0);
  });

  it('replaces existing chunks on re-index', async () => {
    const repo = makeFakeRepo();
    const svc = createRagService({
      embedText: fakeEmbed,
      dimension: 4,
      repo,
      chunker: { maxTokens: 64, overlapTokens: 8 },
    });
    await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 'm1',
      content: 'v1 content first pass',
    });
    await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 'm1',
      content: 'v2 content second pass',
    });
    const rows = repo.listByCompany('c1');
    expect(rows.every((r) => r.contentText.includes('v2'))).toBe(true);
    expect(rows.every((r) => !r.contentText.includes('v1'))).toBe(true);
  });

  it('skips empty content without embedding', async () => {
    const repo = makeFakeRepo();
    const embed = vi.fn(fakeEmbed);
    const svc = createRagService({
      embedText: embed,
      dimension: 4,
      repo,
      chunker: { maxTokens: 64, overlapTokens: 8 },
    });
    await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 'm1',
      content: '   ',
    });
    expect(embed).not.toHaveBeenCalled();
    expect(repo.listByCompany('c1').length).toBe(0);
  });
});

describe('RagService.retrieve', () => {
  it('returns top-K results above threshold, filtered by company', async () => {
    const repo = makeFakeRepo();
    const svc = createRagService({
      embedText: fakeEmbed,
      dimension: 4,
      repo,
      chunker: { maxTokens: 64, overlapTokens: 8 },
    });
    await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 'a',
      content: 'Apples are sweet',
    });
    await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 'b',
      content: 'Oranges are citrus',
    });
    await svc.indexSource({
      companyId: 'c2',
      sourceType: 'message',
      sourceId: 'c',
      content: 'Apples in another company',
    });

    const results = await svc.retrieve({
      companyId: 'c1',
      query: 'apples',
      topK: 5,
      threshold: 0.0,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.sourceId === 'a' || r.sourceId === 'b')).toBe(true);
  });

  it('returns empty when threshold is too high', async () => {
    const repo = makeFakeRepo();
    const svc = createRagService({
      embedText: fakeEmbed,
      dimension: 4,
      repo,
      chunker: { maxTokens: 64, overlapTokens: 8 },
    });
    await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 'a',
      content: 'Apples are sweet',
    });
    const results = await svc.retrieve({
      companyId: 'c1',
      query: 'orange',
      topK: 5,
      threshold: 0.999,
    });
    expect(results).toHaveLength(0);
  });
});

describe('createRagService — custom chunker', () => {
  // The desktop app swaps in the semantic chunker when Settings → Enhanced AI
  // → Semantic Chunking is on; the service must index exactly the chunks the
  // caller's chunker returns, sync or async.
  it('indexes the chunks a supplied chunker returns, in order', async () => {
    const repo = makeFakeRepo();
    const chunk = vi.fn(async (content: string) => content.split(' | '));
    const svc = createRagService({ embedText: fakeEmbed, dimension: 4, repo, chunk });

    const count = await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 's1',
      content: 'first part | second part',
    });

    expect(chunk).toHaveBeenCalledWith('first part | second part');
    expect(count).toBe(2);
    expect(repo.rows.get('c1')?.map((r) => r.contentText)).toEqual(['first part', 'second part']);
  });

  it('skips empty chunks a supplied chunker returns', async () => {
    const repo = makeFakeRepo();
    const svc = createRagService({
      embedText: fakeEmbed,
      dimension: 4,
      repo,
      chunk: () => ['kept', '   ', ''],
    });

    const count = await svc.indexSource({
      companyId: 'c1',
      sourceType: 'message',
      sourceId: 's1',
      content: 'anything',
    });

    expect(count).toBe(1);
    expect(repo.rows.get('c1')?.map((r) => r.contentText)).toEqual(['kept']);
  });
});

describe('RagService.indexSource while other writes happen', () => {
  const ticket = (content: string) => ({
    companyId: 'c1',
    sourceType: 'ticket' as const,
    sourceId: 't1',
    content,
  });

  /** Each call to `embedText` waits until the test settles it. */
  function makeManualService() {
    const repo = makeFakeRepo();
    const calls: Array<{ succeed: () => void; fail: () => void }> = [];
    const embedText: EmbedTextFn = (texts) =>
      new Promise((resolve, reject) => {
        calls.push({
          succeed: () => resolve(texts.map(() => [1, 0, 0, 0])),
          fail: () => reject(new Error('provider down')),
        });
      });
    const service = createRagService({ embedText, dimension: 4, repo, chunk: (text) => [text] });
    const stored = () => repo.listByCompany('c1').map((row) => row.contentText);
    const settle = async (index: number, outcome: 'succeed' | 'fail') => {
      await vi.waitFor(() => expect(calls.length).toBeGreaterThan(index));
      calls[index]?.[outcome]();
    };
    return { service, settle, stored };
  }

  it('keeps the old passages when the new text cannot be embedded', async () => {
    const { service, settle, stored } = makeManualService();
    const first = service.indexSource(ticket('status open'));
    await settle(0, 'succeed');
    await first;

    const second = service.indexSource(ticket('status closed'));
    await settle(1, 'fail');
    await expect(second).rejects.toThrow('provider down');

    expect(stored()).toEqual(['status open']);
  });

  it('keeps the newest text when an older request finishes last', async () => {
    const { service, settle, stored } = makeManualService();
    const older = service.indexSource(ticket('status open'));
    const newer = service.indexSource(ticket('status closed'));
    await settle(1, 'succeed');
    await newer;
    await settle(0, 'succeed');

    expect(await older).toBe(0);
    expect(stored()).toEqual(['status closed']);
  });

  it('does not bring back a source that was deleted while it was embedded', async () => {
    const { service, settle, stored } = makeManualService();
    const indexing = service.indexSource(ticket('status open'));
    service.deleteBySource('t1');
    await settle(0, 'succeed');

    expect(await indexing).toBe(0);
    expect(stored()).toEqual([]);
  });
});
