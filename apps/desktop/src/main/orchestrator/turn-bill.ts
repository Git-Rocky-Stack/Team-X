/** What a model call cost, ready for its run row: from the usage the provider reported, or estimated. */

import type { StreamUsage } from '@team-x/provider-router';

import type { FinishRunInput } from '../db/repos/runs.js';

/** Returns the cost in US dollars as a decimal string, which is how it is stored. */
export type CostCalculator = (call: { provider: string; model: string } & StreamUsage) => string;

export type TurnBill = Pick<
  FinishRunInput,
  | 'promptTokens'
  | 'completionTokens'
  | 'cacheReadTokens'
  | 'cacheWriteTokens'
  | 'costUsd'
  | 'costStatus'
>;

export interface PricedModel {
  calcCost: CostCalculator;
  provider: string;
  model: string;
}

/** The usual rule of thumb for text whose tokens nobody counted. */
const CHARS_PER_TOKEN = 4;

export function billReportedUsage(
  { calcCost, provider, model }: PricedModel,
  usage: StreamUsage,
): TurnBill {
  const cachedInputTokens = usage.cachedInputTokens ?? 0;
  const cacheWriteTokens = usage.cacheWriteTokens ?? 0;
  return {
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    cacheReadTokens: cachedInputTokens,
    cacheWriteTokens,
    costUsd: calcCost({ provider, model, ...usage, cachedInputTokens, cacheWriteTokens }),
    // The provider named the price itself, even if that price is 0.
    ...(usage.costUsd === undefined ? {} : { costStatus: 'known' }),
  };
}

/** For a call that ended before the provider reported its usage. */
export function billInterruptedCall(
  { calcCost, provider, model }: PricedModel,
  text: { sentChars: number; receivedChars: number },
): TurnBill {
  const promptTokens = Math.ceil(text.sentChars / CHARS_PER_TOKEN);
  const completionTokens = Math.ceil(text.receivedChars / CHARS_PER_TOKEN);
  const costUsd = calcCost({ provider, model, promptTokens, completionTokens });
  return {
    promptTokens,
    completionTokens,
    costUsd,
    // Without a price there is nothing to estimate: the runs repo tells free from unknown.
    ...(Number(costUsd) > 0 ? { costStatus: 'estimated' } : {}),
  };
}

/** For a call that failed before the model answered at all. */
export const NOTHING_BILLED: TurnBill = { promptTokens: 0, completionTokens: 0, costUsd: '0' };
