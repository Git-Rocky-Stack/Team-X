import { describe, expect, it } from 'vitest';
import { type CostResult, type PricingTable, calcCostUsd, createCostCalculator } from './cost.js';
import shippedTable from './pricing.json' with { type: 'json' };

describe('calcCostUsd — legacy two-arg form', () => {
  it('computes exact-match Anthropic Opus pricing', () => {
    const r: CostResult = calcCostUsd('claude-opus-4-6', 1000, 1000);
    // 1k input @ $0.005 + 1k output @ $0.025 = $0.030
    expect(r.usd).toBeCloseTo(0.03, 6);
    expect(r.known).toBe(true);
    expect(r.matchedModel).toBe('claude-opus-4-6');
    // Cache components should be zero in legacy form.
    expect(r.breakdown.freshInputUsd).toBeCloseTo(0.005, 6);
    expect(r.breakdown.outputUsd).toBeCloseTo(0.025, 6);
    expect(r.breakdown.cachedInputUsd).toBe(0);
    expect(r.breakdown.cacheWriteUsd).toBe(0);
  });

  it('computes exact-match Anthropic Sonnet pricing', () => {
    const r = calcCostUsd('claude-sonnet-4-6', 2000, 500);
    // 2k input @ $0.003 + 0.5k output @ $0.015 = $0.006 + $0.0075 = $0.0135
    expect(r.usd).toBeCloseTo(0.0135, 6);
    expect(r.known).toBe(true);
  });

  it('computes Haiku pricing with the corrected dated model id (C3)', () => {
    const r = calcCostUsd('claude-haiku-4-5-20251001', 10000, 10000);
    // C3 corrected pricing: 10k input @ $0.001 + 10k output @ $0.005
    //                     = $0.010 + $0.050 = $0.060
    expect(r.usd).toBeCloseTo(0.06, 6);
    expect(r.known).toBe(true);
  });

  it('matches any ollama/* model via wildcard fallback to zero cost', () => {
    const a = calcCostUsd('ollama/qwen2.5:3b', 5000, 5000);
    expect(a.usd).toBe(0);
    expect(a.known).toBe(true);
    expect(a.matchedModel).toBe('ollama/*');

    const b = calcCostUsd('ollama/gemma3:27b', 1, 1);
    expect(b.usd).toBe(0);
    expect(b.known).toBe(true);
  });

  it('returns zero usd and known=false for unknown models', () => {
    const r = calcCostUsd('mystery-model-9000', 1000, 1000);
    expect(r.usd).toBe(0);
    expect(r.known).toBe(false);
    expect(r.matchedModel).toBeNull();
    expect(r.breakdown.freshInputUsd).toBe(0);
  });

  it('handles zero token inputs without crashing', () => {
    const r = calcCostUsd('claude-opus-4-6', 0, 0);
    expect(r.usd).toBe(0);
    expect(r.known).toBe(true);
  });

  it('treats negative tokens as zero (defensive)', () => {
    const r = calcCostUsd('claude-opus-4-6', -100, -100);
    expect(r.usd).toBe(0);
    expect(r.known).toBe(true);
  });
});

describe('calcCostUsd — C3 cache-aware object form', () => {
  it('attributes cache reads at the discounted rate (Anthropic 0.1x)', () => {
    // Sonnet: in=$0.003/1k, cachedIn=$0.0003/1k.
    // 1k fresh + 9k cache-read + 0 cache-write + 0 output.
    const r = calcCostUsd('claude-sonnet-4-6', {
      promptTokens: 1000,
      completionTokens: 0,
      cachedInputTokens: 9000,
      cacheWriteTokens: 0,
    });
    // fresh: 1k * 0.003 = 0.003
    // cached: 9k * 0.0003 = 0.0027
    // total: 0.0057
    expect(r.usd).toBeCloseTo(0.0057, 6);
    expect(r.breakdown.freshInputUsd).toBeCloseTo(0.003, 6);
    expect(r.breakdown.cachedInputUsd).toBeCloseTo(0.0027, 6);
    expect(r.breakdown.cacheWriteUsd).toBe(0);
    expect(r.breakdown.outputUsd).toBe(0);
  });

  it('attributes cache writes at the premium rate (Anthropic 1.25x)', () => {
    // Haiku 4.5: in=$0.001/1k, cacheWrite=$0.00125/1k.
    // 0 fresh + 0 cache-read + 4k cache-write + 0 output.
    const r = calcCostUsd('claude-haiku-4-5-20251001', {
      promptTokens: 0,
      completionTokens: 0,
      cachedInputTokens: 0,
      cacheWriteTokens: 4000,
    });
    // 4k * 0.00125 = 0.005
    expect(r.usd).toBeCloseTo(0.005, 6);
    expect(r.breakdown.cacheWriteUsd).toBeCloseTo(0.005, 6);
    expect(r.breakdown.freshInputUsd).toBe(0);
    expect(r.breakdown.cachedInputUsd).toBe(0);
  });

  it('demonstrates the 8-step agentic-loop savings the audit cited', () => {
    // Mini scenario: 8 iterations of a 4k-token Sonnet prefix.
    //
    // WITHOUT caching (every iteration re-bills the full 4k as fresh):
    //   8 * 4000 * 0.003/1k = $0.096 (input only).
    //
    // WITH caching (turn 1 cache-writes 4k; turns 2-8 cache-read 4k):
    //   write @ premium: 4k * 0.00375/1k = $0.015
    //   read  @ discount: 7 * 4000 * 0.0003/1k = $0.0084
    //   total input: $0.0234
    //
    // Effective input cost ratio: 0.0234 / 0.096 ≈ 24% — i.e. 76% saved.
    const noCache = calcCostUsd('claude-sonnet-4-6', 8 * 4000, 0).usd;
    const withCacheWrite = calcCostUsd('claude-sonnet-4-6', {
      promptTokens: 0,
      completionTokens: 0,
      cacheWriteTokens: 4000,
    }).usd;
    const withCacheReads = calcCostUsd('claude-sonnet-4-6', {
      promptTokens: 0,
      completionTokens: 0,
      cachedInputTokens: 7 * 4000,
    }).usd;
    const withCacheTotal = withCacheWrite + withCacheReads;

    expect(noCache).toBeCloseTo(0.096, 6);
    expect(withCacheTotal).toBeCloseTo(0.0234, 6);
    expect(withCacheTotal / noCache).toBeLessThan(0.25);
  });

  it('sums fresh + cached + write + output components for a realistic Anthropic call', () => {
    const r = calcCostUsd('claude-opus-4-6', {
      promptTokens: 500, // fresh
      completionTokens: 800, // output
      cachedInputTokens: 12_000, // huge cache hit
      cacheWriteTokens: 1000, // small new prefix appended
    });
    // Opus: in=0.005, out=0.025, cachedIn=0.0005, cacheWrite=0.00625.
    // fresh:  500   * 0.005    / 1000 = 0.0025
    // cached: 12000 * 0.0005   / 1000 = 0.0060
    // write:  1000  * 0.00625  / 1000 = 0.00625
    // out:    800   * 0.025    / 1000 = 0.02
    // total:  0.03475
    expect(r.usd).toBeCloseTo(0.03475, 6);
    expect(r.breakdown.freshInputUsd).toBeCloseTo(0.0025, 6);
    expect(r.breakdown.cachedInputUsd).toBeCloseTo(0.006, 6);
    expect(r.breakdown.cacheWriteUsd).toBeCloseTo(0.00625, 6);
    expect(r.breakdown.outputUsd).toBeCloseTo(0.02, 6);
  });

  it('treats negative cache token counts as zero (defensive)', () => {
    const r = calcCostUsd('claude-opus-4-6', {
      promptTokens: 100,
      completionTokens: 100,
      cachedInputTokens: -5000,
      cacheWriteTokens: -1000,
    });
    // Negatives clamped to zero — only fresh + out land in the total.
    // 100 * 0.005/1000 + 100 * 0.025/1000 = 0.0005 + 0.0025 = 0.003
    expect(r.usd).toBeCloseTo(0.003, 6);
    expect(r.breakdown.cachedInputUsd).toBe(0);
    expect(r.breakdown.cacheWriteUsd).toBe(0);
  });

  it('priced cache tokens at zero for ollama/* (local cache benefit is implicit)', () => {
    const r = calcCostUsd('ollama/qwen2.5:3b', {
      promptTokens: 5000,
      completionTokens: 5000,
      cachedInputTokens: 100_000,
      cacheWriteTokens: 100_000,
    });
    expect(r.usd).toBe(0);
    expect(r.breakdown.freshInputUsd).toBe(0);
    expect(r.breakdown.cachedInputUsd).toBe(0);
    expect(r.breakdown.cacheWriteUsd).toBe(0);
    expect(r.breakdown.outputUsd).toBe(0);
  });

  it('returns the pre-C3 result shape extended with a breakdown block (not a regression)', () => {
    const r = calcCostUsd('claude-sonnet-4-6', 1000, 1000);
    // Existing fields preserved verbatim — old callers reading r.usd /
    // r.known / r.matchedModel keep working untouched.
    expect(r.usd).toBeCloseTo(0.018, 6);
    expect(r.known).toBe(true);
    expect(r.matchedModel).toBe('claude-sonnet-4-6');
    // New field is always present — even in legacy form.
    expect(r.breakdown).toBeDefined();
  });
});

/** Prices of its own, so these rules hold whatever the shipped table says. */
const FIXTURE: PricingTable = {
  version: 'fixture',
  currency: 'USD',
  unit: 'per_1k_tokens',
  models: {
    'claude-haiku-4-5': { in: 1, out: 5 },
    'gpt-4o': { in: 10, out: 40 },
    'gpt-4o-mini': { in: 2, out: 8 },
    'gpt-4o-mini-2024-07-18': { in: 3, out: 9 },
    'long-context': {
      in: 1,
      out: 2,
      cachedIn: 0.1,
      cacheWrite: 1.25,
      tiers: [
        { abovePromptTokens: 200_000, in: 4, out: 8, cachedIn: 0.4, cacheWrite: 5 },
        { abovePromptTokens: 100_000, in: 2, out: 4, cachedIn: 0.2, cacheWrite: 2.5 },
      ],
    },
  },
};

describe('dated model ids', () => {
  const price = createCostCalculator(FIXTURE);

  it('prices a dated id as its undated entry, in both date styles', () => {
    expect(price('claude-haiku-4-5-20251001', 1000, 0)).toMatchObject({
      usd: 1,
      known: true,
      matchedModel: 'claude-haiku-4-5',
    });
    expect(price('gpt-4o-2024-08-06', 1000, 0)).toMatchObject({ usd: 10, matchedModel: 'gpt-4o' });
  });

  it('prefers the entry for the exact dated id', () => {
    expect(price('gpt-4o-mini-2024-07-18', 1000, 0).usd).toBe(3);
  });

  it('never prices an unknown model as one with a similar name', () => {
    for (const id of [
      'gpt-4o-audio',
      'gpt-4o-mini-high',
      'claude-haiku-4-5-2025',
      'claude-haiku-4-5-20251001-beta',
      'claude-haiku-4-5-1234567890',
      'constructor',
    ]) {
      expect([id, price(id, 1000, 1000).known]).toEqual([id, false]);
    }
  });
});

describe('prices that rise with the prompt length', () => {
  const price = createCostCalculator(FIXTURE);

  it('keeps the base price up to and including the threshold', () => {
    expect(price('long-context', 100_000, 1000).usd).toBeCloseTo(100 + 2, 6);
  });

  it('charges the whole request the higher price above the threshold', () => {
    expect(price('long-context', 101_000, 1000).usd).toBeCloseTo(101 * 2 + 4, 6);
  });

  it('counts fresh, cached and cache-write input together', () => {
    const result = price('long-context', {
      promptTokens: 1000,
      cachedInputTokens: 99_000,
      cacheWriteTokens: 1000,
      completionTokens: 0,
    });
    expect(result.breakdown.freshInputUsd).toBeCloseTo(2, 6);
    expect(result.breakdown.cachedInputUsd).toBeCloseTo(99 * 0.2, 6);
    expect(result.breakdown.cacheWriteUsd).toBeCloseTo(2.5, 6);
  });

  it('prices each request by its own prompt when the counts add up several', () => {
    const total = (...prompts: number[]) => {
      const requests = prompts.map((promptTokens) => ({ promptTokens, completionTokens: 1000 }));
      return price('long-context', {
        promptTokens: prompts.reduce((sum, prompt) => sum + prompt, 0),
        completionTokens: prompts.length * 1000,
        requests,
      });
    };
    expect(total(90_000, 60_000).usd).toBeCloseTo(150 + 2 * 2, 6);
    const mixed = total(49_000, 101_000);
    expect(mixed.usd).toBeCloseTo(49 + 2 + 101 * 2 + 4, 6);
    expect(mixed.breakdown.outputUsd).toBeCloseTo(2 + 4, 6);
  });

  it('uses the highest tier the prompt passes, whatever their order', () => {
    expect(price('long-context', 201_000, 0).usd).toBeCloseTo(201 * 4, 6);
  });
});

describe('the shipped price table', () => {
  const { models } = shippedTable as PricingTable;

  it.each(Object.entries(models))('has sensible rates for %s', (_id, { tiers = [], ...base }) => {
    for (const { in: input, out, cachedIn, cacheWrite } of [base, ...tiers]) {
      for (const rate of [input, out, cachedIn ?? 0, cacheWrite ?? 0]) {
        expect(Number.isFinite(rate) && rate >= 0).toBe(true);
      }
      expect(cachedIn ?? input).toBeLessThanOrEqual(input);
    }
    for (const tier of tiers) {
      expect(tier.in).toBeGreaterThanOrEqual(base.in);
      expect(tier.out).toBeGreaterThanOrEqual(base.out);
    }
  });
});
