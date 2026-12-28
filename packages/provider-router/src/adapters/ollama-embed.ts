/**
 * Ollama embedding adapter. Calls `/api/embed` on a local Ollama
 * instance. Default dimension for `nomic-embed-text` is 768.
 *
 * Phase 5 — M29.
 */

import type { EmbedAdapter } from '../embed.js';
import { postEmbedRequest, withoutTrailingSlashes } from './embed-request.js';

export interface OllamaEmbedAdapterOptions {
  /** With or without the `/api` the chat provider's base URL ends in. */
  baseURL?: string;
  model: string;
  dimension: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function embedUrl(baseURL: string): string {
  const root = withoutTrailingSlashes(baseURL).replace(/\/api$/, '');
  return `${root}/api/embed`;
}

export function makeOllamaEmbedAdapter(opts: OllamaEmbedAdapterOptions): EmbedAdapter {
  const url = embedUrl(opts.baseURL ?? 'http://127.0.0.1:11434');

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
