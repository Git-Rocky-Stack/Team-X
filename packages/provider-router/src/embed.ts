/**
 * Embedding interface — the provider-router's single seam for
 * turning text into vectors. Mirrors the `ProviderStreamFn` pattern
 * for chat: a minimal adapter contract, a pure factory that enforces
 * invariants (dimension + count), and zero coupling to any specific
 * provider SDK outside the adapter files.
 *
 * Phase 5 — M29.
 */

export interface EmbedAdapter {
  readonly model: string;
  readonly dimension: number;
  embed(texts: string[]): Promise<number[][]>;
}

export type EmbedTextFn = (texts: string[]) => Promise<number[][]>;

/**
 * Text could not be turned into vectors, whatever the reason: the provider is
 * unreachable, too slow, refused by a policy, or answered with the wrong shape.
 * The message says which, in words a person can act on.
 */
export class EmbeddingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'EmbeddingError';
  }
}

function assertUsable(vectors: number[][], expectedCount: number, dimension: number): void {
  if (vectors.length !== expectedCount) {
    throw new EmbeddingError(
      `The embedding model returned ${vectors.length} vectors for ${expectedCount} inputs (count mismatch).`,
    );
  }
  for (const vector of vectors) {
    if (vector?.length === dimension) continue;
    throw new EmbeddingError(
      `The embedding model returned vectors of dimension ${vector?.length ?? 0}, but ${dimension} is configured.`,
    );
  }
}

/** Every failure of the returned function is an `EmbeddingError`. */
export function createEmbedText(adapter: EmbedAdapter): EmbedTextFn {
  return async (texts: string[]): Promise<number[][]> => {
    if (texts.length === 0) return [];
    try {
      const vectors = await adapter.embed(texts);
      assertUsable(vectors, texts.length, adapter.dimension);
      return vectors;
    } catch (err) {
      if (err instanceof EmbeddingError) throw err;
      throw new EmbeddingError(err instanceof Error ? err.message : String(err), { cause: err });
    }
  };
}
