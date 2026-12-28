import pricingData from './pricing.json' with { type: 'json' };

export interface CostResult {
  /**
   * Total cost in USD for this LLM call. Sum of:
   *   freshInput * inRate + cachedInput * cachedInRate +
   *   cacheWrite * cacheWriteRate + output * outRate.
   *
   * For models without cache pricing (Ollama, anything local), the cache
   * components silently contribute zero — the total degenerates to the
   * pre-C3 fresh-input + output formula.
   */
  usd: number;
  /** True when the model id (or its wildcard family) had a pricing entry. */
  known: boolean;
  /** The exact model id from pricing.json that matched, or null if unknown. */
  matchedModel: string | null;
  /**
   * Per-component breakdown for downstream attribution. Useful for the
   * Telemetry tab's cost-explainer drill-down so a user can see where the
   * spend went (fresh input vs cache write vs cache read vs output).
   */
  breakdown: CostBreakdown;
}

export interface CostBreakdown {
  /** USD spent on fresh (un-cached, non-cache-write) input tokens. */
  freshInputUsd: number;
  /** USD spent on cache READS (the discounted re-use of a prior cached prefix). */
  cachedInputUsd: number;
  /** USD spent on cache WRITES (the premium-priced first-time caching of a prefix). */
  cacheWriteUsd: number;
  /** USD spent on completion / output tokens. */
  outputUsd: number;
}

interface TokenRates {
  in: number;
  out: number;
  /** Cache READ rate (per 1k tokens). Falls back to `in` when absent. */
  cachedIn?: number;
  /** Cache WRITE rate (per 1k tokens). Falls back to `in` when absent. */
  cacheWrite?: number;
}

/** Rates for the whole request once its prompt is longer than `abovePromptTokens`. */
interface PriceTier extends TokenRates {
  abovePromptTokens: number;
}

interface ModelPrice extends TokenRates {
  tiers?: PriceTier[];
}

export interface PricingTable {
  version: string;
  currency: string;
  unit: string;
  notes?: string;
  models: Record<string, ModelPrice>;
}

const shippedPricing = pricingData as PricingTable;

/** A release date at the end of a model id: `-20251001` or `-2024-07-18`. */
const DATE_SUFFIX = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/;

function exactPrice(
  modelId: string,
  models: PricingTable['models'],
): { price: ModelPrice; matched: string } | null {
  return Object.hasOwn(models, modelId)
    ? { price: models[modelId] as ModelPrice, matched: modelId }
    : null;
}

/**
 * Resolve a model id against the pricing table:
 *
 * 1. Its exact entry.
 * 2. For a dated id, the entry without the date. Only a date is cut off, so an
 *    unknown model is never priced as one with a similar name.
 * 3. The first wildcard entry (`ollama/*`) whose prefix matches.
 */
function lookupPrice(
  modelId: string,
  { models }: PricingTable,
): { price: ModelPrice; matched: string } | null {
  const named = exactPrice(modelId, models) ?? exactPrice(modelId.replace(DATE_SUFFIX, ''), models);
  if (named) return named;

  for (const [key, price] of Object.entries(models)) {
    if (!key.includes('*')) continue;
    const prefix = key.slice(0, key.indexOf('*'));
    if (modelId.startsWith(prefix)) {
      return { price, matched: key };
    }
  }
  return null;
}

/** The rates for a prompt of this length: the highest tier it passes, else the base price. */
function ratesFor(price: ModelPrice, promptLength: number): TokenRates {
  let rates: TokenRates = price;
  let threshold = -1;
  for (const tier of price.tiers ?? []) {
    if (promptLength > tier.abovePromptTokens && tier.abovePromptTokens > threshold) {
      rates = tier;
      threshold = tier.abovePromptTokens;
    }
  }
  return rates;
}

/**
 * Token counts handed to `calcCostUsd`. All cache fields are optional so
 * providers without prompt caching (Ollama, OpenAI in non-cached mode,
 * older Anthropic models) can keep calling the two-token form.
 *
 * Semantics — matches Anthropic's `usage` shape exactly:
 *
 *   - `promptTokens` is the FRESH input count. Tokens that were cache-read
 *     or cache-written are NOT included here. (This mirrors Anthropic's
 *     `response.usage.input_tokens` which the SDK passes through verbatim.)
 *   - `cachedInputTokens` is the cache READ count (`cache_read_input_tokens`).
 *   - `cacheWriteTokens` is the cache WRITE count
 *     (`cache_creation_input_tokens`).
 *   - `completionTokens` is the output count (`output_tokens`).
 *
 * For non-cache-aware callers, omit the cache fields and the calculation
 * collapses to the pre-C3 formula.
 */
export interface CostInput {
  promptTokens: number;
  completionTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  /**
   * The counts of each request, when the counts above add up several. A price
   * tier depends on the prompt of each request, so each is priced on its own.
   */
  requests?: readonly Omit<CostInput, 'requests'>[];
}

const ZERO_BREAKDOWN: CostBreakdown = {
  freshInputUsd: 0,
  cachedInputUsd: 0,
  cacheWriteUsd: 0,
  outputUsd: 0,
};

function priceRequest(price: ModelPrice, input: CostInput): CostBreakdown {
  const freshIn = Math.max(0, input.promptTokens);
  const out = Math.max(0, input.completionTokens);
  const cachedIn = Math.max(0, input.cachedInputTokens ?? 0);
  const cacheWrite = Math.max(0, input.cacheWriteTokens ?? 0);
  const rates = ratesFor(price, freshIn + cachedIn + cacheWrite);
  return {
    freshInputUsd: (freshIn / 1000) * rates.in,
    cachedInputUsd: (cachedIn / 1000) * (rates.cachedIn ?? rates.in),
    cacheWriteUsd: (cacheWrite / 1000) * (rates.cacheWrite ?? rates.in),
    outputUsd: (out / 1000) * rates.out,
  };
}

/** Prices one LLM call: `(model, promptTokens, completionTokens)`, or `(model, tokens)` with cache counts. */
export type CostFunction = (
  modelId: string,
  promptTokensOrInput: number | CostInput,
  completionTokens?: number,
) => CostResult;

/**
 * Build a calculator over a pricing table.
 *
 * Negative token counts are clamped to zero, so a provider bug never produces
 * a negative cost. Cache tokens without a rate of their own pay the `in` rate:
 * a missing rate may overstate a cost but never hides one.
 */
export function createCostCalculator(table: PricingTable): CostFunction {
  return (modelId, promptTokensOrInput, completionTokens) => {
    const input: CostInput =
      typeof promptTokensOrInput === 'number'
        ? { promptTokens: promptTokensOrInput, completionTokens: completionTokens ?? 0 }
        : promptTokensOrInput;

    const hit = lookupPrice(modelId, table);
    if (!hit) {
      return { usd: 0, known: false, matchedModel: null, breakdown: { ...ZERO_BREAKDOWN } };
    }

    const breakdown: CostBreakdown = { ...ZERO_BREAKDOWN };
    for (const request of input.requests ?? [input]) {
      const cost = priceRequest(hit.price, request);
      breakdown.freshInputUsd += cost.freshInputUsd;
      breakdown.cachedInputUsd += cost.cachedInputUsd;
      breakdown.cacheWriteUsd += cost.cacheWriteUsd;
      breakdown.outputUsd += cost.outputUsd;
    }
    return {
      usd:
        breakdown.freshInputUsd +
        breakdown.cachedInputUsd +
        breakdown.cacheWriteUsd +
        breakdown.outputUsd,
      known: true,
      matchedModel: hit.matched,
      breakdown,
    };
  };
}

/** Prices one LLM call with the table Team-X ships. */
export const calcCostUsd: CostFunction = createCostCalculator(shippedPricing);
