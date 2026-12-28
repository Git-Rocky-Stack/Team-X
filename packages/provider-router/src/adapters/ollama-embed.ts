/**
 * Ollama embedding adapter. Calls `/api/embed` on a local Ollama
 * instance. Default dimension for `nomic-embed-text` is 768.
 *
 * Phase 5 — M29.
 */

import type { EmbedAdapter } from '../embed.js';
import { postEmbedRequest } from './embed-request.js';
import { ollamaServer } from './ollama.js';

export interface OllamaEmbedAdapterOptions {
  /** As for a chat: with or without `/api`. Defaults to this computer. */
  baseURL?: string;
  model: string;
  dimension: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function makeOllamaEmbedAdapter(opts: OllamaEmbedAdapterOptions): EmbedAdapter {
  const url = `${ollamaServer(opts.baseURL)}/api/embed`;

  return {
    model: opts.model,
    dimension: opts.dimension,
    async embed(texts: string[]): Promise<number[][]> {
      const json = (await postEmbedRequest({
        service: 'Ollama',
        url,
        model: opts.model,
        texts,
        fetchImpl: opts.fetchImpl,
        timeoutMs: opts.timeoutMs,
      })) as { embeddings?: number[][] };
      if (!Array.isArray(json.embeddings)) {
        throw new Error('Ollama returned no embeddings.');
      }
      return json.embeddings;
    },
  };
}
