/**
 * Query expansion: other wordings of a question, so that retrieval also finds
 * passages that say the same thing differently.
 */

/** The names a company uses, to be matched with their ids. */
export interface EntityContext {
  companyId: string;
  employees?: Array<{ id: string; name: string; aliases: string[] }>;
  projects?: Array<{ id: string; name: string; aliases: string[] }>;
}

export interface ExpandedQuery {
  /** The question itself first, then its variants. No two are alike. */
  expansions: string[];
  /** How much a match for each expansion counts, 0 to 1. */
  weights: number[];
}

export interface QueryExpansionService {
  expand(query: string, context: EntityContext): Promise<ExpandedQuery>;
}

interface Variant {
  text: string;
  weight: number;
}

const MAX_EXPANSIONS = 8;
const MAX_HYPOTHETICAL_PASSAGES = 3;

/**
 * Puts `replacement` in place of every whole-word occurrence of `term`, or
 * returns null when there is none. Names are free text: "C++ migration" and
 * "Site (v2)" are not patterns, and `\b` does not hold next to "+" or ")".
 */
function replaceTerm(query: string, term: string, replacement: string): string | null {
  const literal = term.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])`, 'giu');
  const replaced = query.replace(pattern, () => replacement);
  return replaced === query ? null : replaced;
}

/** The question with the id of each employee or project in place of the name. */
function withIds(query: string, context: EntityContext): Variant[] {
  const variants: Variant[] = [];
  const add = (name: string, id: string): boolean => {
    const text = replaceTerm(query, name, id);
    if (text !== null) variants.push({ text, weight: 0.72 });
    return text !== null;
  };
  for (const employee of context.employees ?? []) {
    if (!add(employee.name, employee.id)) continue;
    for (const alias of employee.aliases) add(alias, employee.id);
  }
  for (const project of context.projects ?? []) add(project.name, project.id);
  return variants;
}

/** Passages a model expects to answer the question (HyDE), to be matched with real ones. */
async function hypotheticalPassages(
  query: string,
  complete: (prompt: string) => Promise<string>,
): Promise<Variant[]> {
  const reply =
    await complete(`You are a search assistant. Generate a hypothetical document that would be a highly relevant answer to this question:

Question: ${query}

Generate a concise, factual document (under 256 tokens) that directly addresses the question. Include specific details, names, IDs, and data points if applicable.`);
  return reply
    .split(/\n\n+/g)
    .filter((passage) => passage.trim().length > 20)
    .slice(0, MAX_HYPOTHETICAL_PASSAGES)
    .map((text) => ({ text, weight: 0.3 }));
}

/** With `complete`, a model also drafts hypothetical answers. Without it, no model is called. */
export function createQueryExpansionService(
  options: { complete?: (prompt: string) => Promise<string> } = {},
): QueryExpansionService {
  return {
    async expand(query, context) {
      const variants: Variant[] = [
        { text: query, weight: 1 },
        { text: `What is ${query}?`, weight: 0.7 },
        ...withIds(query, context),
        ...(options.complete ? await hypotheticalPassages(query, options.complete) : []),
      ];
      const unique = new Map<string, Variant>();
      for (const variant of variants) {
        const key = variant.text.toLowerCase().trim();
        if (!unique.has(key)) unique.set(key, variant);
      }
      const kept = [...unique.values()].slice(0, MAX_EXPANSIONS);
      return { expansions: kept.map((v) => v.text), weights: kept.map((v) => v.weight) };
    },
  };
}
