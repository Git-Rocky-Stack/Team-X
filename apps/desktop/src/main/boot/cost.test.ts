import { describe, expect, it } from 'vitest';

import { createCallPricing, createPriceKnowledge } from './cost.js';

const prices = createPriceKnowledge((id) => id === 'lan-provider');

describe('createPriceKnowledge', () => {
  it('knows the price of a model in the table and of every free provider', () => {
    expect(prices.isPriceKnown('anthropic', 'claude-sonnet-4-6')).toBe(true);
    expect(prices.isPriceKnown('ollama-local', 'anything')).toBe(true);
    expect(prices.isPriceKnown('local-gguf', 'anything.gguf')).toBe(true);
    expect(prices.isPriceKnown('test-mode', 'anything')).toBe(true);
    expect(prices.isPriceKnown('lan-provider', 'anything')).toBe(true);
  });

  it('does not know the price of an unlisted model', () => {
    expect(prices.isPriceKnown('openai', 'model-from-next-year')).toBe(false);
  });

  it('never prices an external runtime, even one named like a model', () => {
    expect(prices.isPriceKnown('runtime:codex-cli', 'claude-sonnet-4-6')).toBe(false);
  });

  it('calls only providers on this machine free', () => {
    expect(prices.isFree('lan-provider')).toBe(true);
    expect(prices.isFree('anthropic')).toBe(false);
    expect(prices.isFree('runtime:codex-cli')).toBe(false);
  });
});

describe('createCallPricing', () => {
  const calcCost = createCallPricing(prices);
  const usage = { promptTokens: 1000, completionTokens: 1000 };

  it('prices a call with the table', () => {
    expect(calcCost({ provider: 'anthropic', model: 'claude-sonnet-4-6', ...usage })).toBe(
      '0.018000',
    );
  });

  it('takes what the provider says it charged, whatever the table says', () => {
    const model = 'claude-sonnet-4-6';
    expect(calcCost({ provider: 'openrouter', model, ...usage, costUsd: 0.5 })).toBe('0.500000');
    expect(calcCost({ provider: 'openrouter', model, ...usage, costUsd: 0 })).toBe('0.000000');
  });

  it('charges nothing for a priced model that runs on this machine or in a runtime', () => {
    for (const provider of ['lan-provider', 'runtime:codex-cli']) {
      expect(calcCost({ provider, model: 'claude-sonnet-4-6', ...usage })).toBe('0.000000');
    }
  });
});
