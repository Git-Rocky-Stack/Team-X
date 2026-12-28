/**
 * OpenAI embedding adapter. Uses `text-embedding-3-small` (1536-dim)
 * by default. Compatible with any OpenAI-style endpoint (OpenAI,
 * Together, Fireworks, OpenRouter, OpenAI-compat).
 *
 * Phase 5 — M29.
 */

import type { EmbedAdapter } from '../embed.js';
import { postEmbedRequest, withoutTrailingSlashes } from './embed-request.js';

export interface OpenAIEmbedAdapterOptions {
  apiKey: string;
  model: string;
  dimension: number;
  baseURL?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function makeOpenAIEmbedAdapter(opts: OpenAIEmbedAdapterOptions): EmbedAdapter {
  const baseURL = withoutTrailingSlashes(opts.baseURL ?? 'https://api.openai.com/v1');

  return {
    model: opts.model,
    dimension: opts.dimension,
    async embed(texts: string[]): Promise<number[][]> {
      const json = (await postEmbedRequest({
        service: 'the embedding provider',
        url: `${baseURL}/embeddings`,
        headers: { Authorization: `Bearer ${opts.apiKey}` },
        model: opts.model,
        texts,
        fetchImpl: opts.fetchImpl,
        timeoutMs: opts.timeoutMs,
      })) as { data?: Array<{ embedding: number[]; index: number }> };
      if (!json.data) throw new Error('The embedding provider returned no data.');
      return [...json.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
    },
  };
}
