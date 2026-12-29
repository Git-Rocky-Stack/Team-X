/** What the app knows about prices: whose work is free, whose price is unknown, and what a call costs. */

import { calcCostUsd } from '@team-x/telemetry-core';

import type { CostCalculator } from '../orchestrator/turn-bill.js';
import { getProvidersService } from '../services/providers.js';

/** Providers without a row that marks them local: the seeded Ollama, GGUF models and test mode. */
const FREE_PROVIDER_ID = /^(?:ollama|local-gguf|test-mode)/;

/** By the provider id and model stored on a run. */
export interface PriceKnowledge {
  isFree(provider: string): boolean;
  isPriceKnown(provider: string, model: string): boolean;
}

export function createPriceKnowledge(
  isLocalProvider: (providerId: string) => boolean,
): PriceKnowledge {
  const isFree = (provider: string) => FREE_PROVIDER_ID.test(provider) || isLocalProvider(provider);
  return {
    isFree,
    isPriceKnown: (provider, model) =>
      isFree(provider) ||
      // An external runtime stores its profile name as the model, so the table has no price for it.
      (!provider.startsWith('runtime:') && calcCostUsd(model, 0, 0).known),
  };
}

/** Asks for the provider each time, so one added or changed later counts. */
export const priceKnowledge = createPriceKnowledge(
  (providerId) => getProvidersService().get(providerId)?.privacyTier === 'local',
);

export function createCallPricing({ isPriceKnown, isFree }: PriceKnowledge): CostCalculator {
  return ({ provider, model, costUsd, ...usage }) => {
    if (costUsd !== undefined) return costUsd.toFixed(6);
    // A free provider may serve a model that has a price elsewhere.
    if (isFree(provider) || !isPriceKnown(provider, model)) return '0.000000';
    return calcCostUsd(model, usage).usd.toFixed(6);
  };
}

/** The cost of one call in US dollars, as the decimal string that is stored. */
export const calcCost: CostCalculator = createCallPricing(priceKnowledge);
