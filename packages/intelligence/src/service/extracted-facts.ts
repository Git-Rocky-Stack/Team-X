import type { ExtractedFact, FactType } from '../memory/index.js';

const FACT_TYPES: ReadonlySet<FactType> = new Set<FactType>([
  'preference',
  'status',
  'decision',
  'relationship',
  'event',
  'metric',
  'procedure',
  'custom',
]);

/**
 * Turn a model's fact-extraction reply into stored facts.
 *
 * The reply is untrusted shape: anything that is not an object with a
 * non-empty `fact` string and a finite `confidence` is dropped rather than
 * stored as a malformed row. An unknown `type` is kept as `custom`, and only
 * string entities survive. Fields are copied explicitly so a reply cannot
 * inject keys such as `id` or `companyId`.
 */
export function toExtractedFacts(
  parsed: unknown,
  ctx: { companyId: string; sourceId: string },
): ExtractedFact[] {
  if (!Array.isArray(parsed)) return [];
  const now = Date.now();
  const facts: ExtractedFact[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.fact !== 'string' || raw.fact.trim().length === 0) continue;
    if (typeof raw.confidence !== 'number' || !Number.isFinite(raw.confidence)) continue;
    const type =
      typeof raw.type === 'string' && FACT_TYPES.has(raw.type as FactType)
        ? (raw.type as FactType)
        : 'custom';
    const entities = Array.isArray(raw.entities)
      ? raw.entities.filter((e): e is string => typeof e === 'string' && e.trim().length > 0)
      : [];
    facts.push({
      id: `fact_${now}_${Math.random().toString(36).slice(2)}`,
      companyId: ctx.companyId,
      sourceId: ctx.sourceId,
      fact: raw.fact.trim(),
      type,
      confidence: Math.min(1, Math.max(0, raw.confidence)),
      entities,
      observedAt: now,
      extractedAt: now,
      accessCount: 0,
      lastAccessedAt: now,
    });
  }
  return facts;
}
