import type { ExtractedFact, FactType } from '../memory/long-term.js';

import { parseModelJson } from './model-json.js';

/** A fact the model is less sure of than this is not kept. */
const MIN_CONFIDENCE = 0.7;

const FACT_TYPES: ReadonlySet<string> = new Set<FactType>([
  'preference',
  'status',
  'decision',
  'relationship',
  'event',
  'metric',
  'procedure',
  'custom',
]);

const isFactType = (type: unknown): type is FactType =>
  typeof type === 'string' && FACT_TYPES.has(type);

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

/**
 * The facts in a model's reply to the extraction prompt.
 *
 * The reply is untrusted: anything that is not an object with a non-empty
 * `fact` and a finite `confidence` is dropped rather than stored as a
 * malformed row. An unknown `type` is kept as `custom`, and only string
 * entities survive. Fields are copied one by one, so a reply cannot set keys
 * such as `id` or `companyId`.
 *
 * Throws when the reply holds no JSON.
 */
export function factsFromReply(
  reply: string,
  source: { companyId: string; sourceId: string },
): ExtractedFact[] {
  const parsed = parseModelJson(reply);
  if (!Array.isArray(parsed)) return [];
  const now = Date.now();
  const facts: ExtractedFact[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue;
    const { fact, type, confidence, entities } = item as Record<string, unknown>;
    if (!isText(fact) || typeof confidence !== 'number' || !Number.isFinite(confidence)) continue;
    if (confidence < MIN_CONFIDENCE) continue;
    facts.push({
      id: `fact_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
      ...source,
      fact: fact.trim(),
      type: isFactType(type) ? type : 'custom',
      confidence: Math.min(1, confidence),
      entities: Array.isArray(entities) ? entities.filter(isText) : [],
      observedAt: now,
      extractedAt: now,
    });
  }
  return facts;
}
