import type { RetrievalHit } from '../rag/service.js';

import type { AiServiceConfig } from './ai-service-types.js';

/**
 * Generate the answer for a query from its retrieved context.
 *
 * Grounding rules are stated to the model explicitly: answer from the
 * supplied context, and say so when the context does not cover the
 * question. That is what keeps a retrieval-backed answer honest — the
 * alternative (letting the model fill gaps silently) is how a RAG system
 * starts inventing citations.
 *
 * With no LLM configured there is nothing that can write prose. The
 * service returns a plainly-labelled digest rather than dressing a
 * string-concatenation up as a generated answer.
 */
export async function generateAnswer(
  llm: AiServiceConfig['llm'],
  query: string,
  hits: RetrievalHit[],
): Promise<string> {
  if (!llm) {
    const digest =
      hits.length > 0
        ? hits.map((h, i) => `[${i + 1}] ${h.contentText}`).join('\n')
        : '(no matching context found)';
    return `No language model is configured, so this is the retrieved context rather than a generated answer:\n${digest}`;
  }

  const context =
    hits.length > 0
      ? hits
          .map((h, i) => `[${i + 1}] (source: ${h.sourceType}/${h.sourceId})\n${h.contentText}`)
          .join('\n\n')
      : '(no matching context was retrieved)';

  return llm.complete(
    [
      'Answer the question using only the context below.',
      'If the context does not contain the answer, say so plainly instead of guessing.',
      'Cite the bracketed context numbers you relied on.',
      '',
      'Context:',
      context,
      '',
      `Question: ${query}`,
    ].join('\n'),
  );
}
