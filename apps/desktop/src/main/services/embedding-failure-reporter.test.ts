import { createEmbedText } from '@team-x/provider-router';
import { describe, expect, it, vi } from 'vitest';

import { createEmbeddingFailureReporter } from './embedding-failure-reporter.js';
import { PrivacyTierViolationError } from './privacy-guard.js';

const privacyRefusal = new PrivacyTierViolationError({
  provider: { id: 'openai', name: 'OpenAI', privacyTier: 'proprietary-cloud' },
  model: 'text-embedding-3-small',
  maxTier: 'local',
  remedyScope: 'retrieval',
  purpose: 'embedding',
});

/** What a caller of the embedding function catches when the adapter fails with `cause`. */
function embeddingFailure(cause: Error): Promise<unknown> {
  const embedText = createEmbedText({
    model: 'm',
    dimension: 2,
    embed: () => Promise.reject(cause),
  });
  return embedText(['hello']).catch((err: unknown) => err);
}

describe('createEmbeddingFailureReporter', () => {
  it('accepts a privacy refusal and says so once per scope', async () => {
    const refusal = await embeddingFailure(privacyRefusal);
    const warn = vi.fn();
    const report = createEmbeddingFailureReporter({ warn });

    expect(report('retrieval:co-1', refusal)).toBe(true);
    expect(report('retrieval:co-1', refusal)).toBe(true);
    expect(report('indexing', refusal)).toBe(true);

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]?.[0]).toMatch(/Embedding provider "OpenAI/);
    expect(warn.mock.calls[0]?.[0]).toMatch(/without semantic search/);
    expect(warn.mock.calls[0]?.[0]).toMatch(/Rebuild, in Settings, Providers, under Search index,/);
  });

  it('accepts an unreachable provider, and reports again when the reason changes', async () => {
    const warn = vi.fn();
    const report = createEmbeddingFailureReporter({ warn });
    const unreachable = await embeddingFailure(new Error('Could not reach Ollama.'));
    const slow = await embeddingFailure(new Error('No answer in time from Ollama.'));

    expect([unreachable, unreachable, slow].map((err) => report('indexing', err))).toEqual([
      true,
      true,
      true,
    ]);
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('Could not reach Ollama.'),
      expect.stringContaining('No answer in time from Ollama.'),
    ]);
  });

  it('rejects any other error, so it still fails loudly', () => {
    const warn = vi.fn();
    const report = createEmbeddingFailureReporter({ warn });

    expect(report('indexing', new Error('database is locked'))).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});
