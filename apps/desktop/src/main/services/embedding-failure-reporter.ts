/**
 * The one place that decides what a failed embedding means: no semantic
 * results, never a failed chat turn. Retrieval carries on (tickets, goals,
 * projects and vault still match lexically) and indexing pauses.
 *
 * This holds for a Settings → Privacy refusal and for a provider that is
 * down, too slow or misconfigured alike. Any other error is not accepted, so
 * it still fails loudly.
 */
import { EmbeddingError } from '@team-x/provider-router';

export type EmbeddingFailureReporter = (scope: string, err: unknown) => boolean;

export function createEmbeddingFailureReporter(
  deps: { warn?: (message: string) => void } = {},
): EmbeddingFailureReporter {
  const warn = deps.warn ?? ((message: string) => console.warn(message));
  const lastReason = new Map<string, string>();
  return (scope, err) => {
    if (!(err instanceof EmbeddingError)) return false;
    if (lastReason.get(scope) !== err.message) {
      lastReason.set(scope, err.message);
      warn(
        `[rag] ${scope}: ${err.message} Until then, retrieval runs without semantic search and new content is not indexed (Rebuild, in Settings, Providers, under Search index, catches up afterwards).`,
      );
    }
    return true;
  };
}
