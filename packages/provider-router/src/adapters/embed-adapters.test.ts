import { describe, expect, it, vi } from 'vitest';

import { makeOllamaEmbedAdapter } from './ollama-embed.js';
import { makeOpenAIEmbedAdapter } from './openai-embed.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** A server that accepts the request and never answers. */
const silentServer = vi.fn(
  (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    }),
) as unknown as typeof fetch;

const unreachableServer = vi.fn(async () => {
  throw new TypeError('fetch failed');
}) as unknown as typeof fetch;

describe('makeOllamaEmbedAdapter', () => {
  function requestedUrl(baseURL?: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const fetchImpl = vi.fn(async (url: unknown) => {
        resolve(String(url));
        return jsonResponse({ embeddings: [[1, 0]] });
      }) as unknown as typeof fetch;
      makeOllamaEmbedAdapter({
        model: 'nomic-embed-text',
        dimension: 2,
        fetchImpl,
        ...(baseURL === undefined ? {} : { baseURL }),
      })
        .embed(['hello'])
        .catch(reject);
    });
  }

  it.each([
    ['http://localhost:11434/api'],
    ['http://localhost:11434/api/'],
    ['http://localhost:11434/'],
    ['http://localhost:11434'],
    ['http://localhost:11434/v1'],
  ])('posts to /api/embed once for a base URL of %s', async (baseURL) => {
    expect(await requestedUrl(baseURL)).toBe('http://localhost:11434/api/embed');
  });

  it('defaults to the server that a chat uses', async () => {
    expect(await requestedUrl()).toBe('http://localhost:11434/api/embed');
  });

  it('returns the vectors in order', async () => {
    const embeddings = [
      [1, 0],
      [0, 1],
    ];
    const adapter = makeOllamaEmbedAdapter({
      model: 'm',
      dimension: 2,
      fetchImpl: (async () => jsonResponse({ embeddings })) as typeof fetch,
    });
    expect(await adapter.embed(['a', 'b'])).toEqual(embeddings);
  });

  it('passes on what Ollama says when it refuses', async () => {
    const adapter = makeOllamaEmbedAdapter({
      model: 'm',
      dimension: 2,
      fetchImpl: (async () => jsonResponse({ error: 'model "m" not found' }, 404)) as typeof fetch,
    });
    await expect(adapter.embed(['a'])).rejects.toThrow(
      'The request to Ollama at http://localhost:11434 failed with status 404: model "m" not found',
    );
  });

  it('names the address when Ollama is not running', async () => {
    const adapter = makeOllamaEmbedAdapter({
      baseURL: 'http://localhost:11434/api',
      model: 'm',
      dimension: 2,
      fetchImpl: unreachableServer,
    });
    await expect(adapter.embed(['a'])).rejects.toThrow(
      'Could not reach Ollama at http://localhost:11434.',
    );
  });

  it('gives up on a server that never answers', async () => {
    const adapter = makeOllamaEmbedAdapter({
      model: 'm',
      dimension: 2,
      fetchImpl: silentServer,
      timeoutMs: 20,
    });
    await expect(adapter.embed(['a'])).rejects.toThrow(
      'No answer in time from Ollama at http://localhost:11434.',
    );
  });
});

describe('makeOpenAIEmbedAdapter', () => {
  const OPTIONS = { apiKey: 'k', model: 'text-embedding-3-small', dimension: 2 };

  it('restores the input order and accepts a base URL with a trailing slash', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
      }),
    );
    const adapter = makeOpenAIEmbedAdapter({
      ...OPTIONS,
      baseURL: 'https://example.test/v1/',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(await adapter.embed(['a', 'b'])).toEqual([
      [1, 0],
      [0, 1],
    ]);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.test/v1/embeddings',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer k' }),
      }),
    );
  });

  it.each([
    [JSON.stringify({ error: { message: 'Incorrect API key.' } }), 'Incorrect API key.'],
    ['Bad gateway', 'Bad gateway'],
  ])('passes on why the request was refused: %s', async (body, reason) => {
    const fetchImpl = (async () => new Response(body, { status: 401 })) as typeof fetch;
    const adapter = makeOpenAIEmbedAdapter({ ...OPTIONS, fetchImpl });
    await expect(adapter.embed(['a'])).rejects.toThrow(`failed with status 401: ${reason}`);
  });

  it('gives up on a server that never answers', async () => {
    const adapter = makeOpenAIEmbedAdapter({ ...OPTIONS, fetchImpl: silentServer, timeoutMs: 20 });
    await expect(adapter.embed(['a'])).rejects.toThrow(
      'No answer in time from the embedding provider at https://api.openai.com.',
    );
  });
});
