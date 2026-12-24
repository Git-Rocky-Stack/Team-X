/** What a model call cost, ready for its run row: from the usage the provider reported, or estimated. */

import type { StreamMessage, StreamUsage } from '@team-x/provider-router';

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

/** One model call, as far as it has come. */
export interface ModelCall {
  /** Null until the provider reports it, which it does at the end. */
  usage: StreamUsage | null;
  hasAnswered: boolean;
  sentChars: number;
  receivedChars: number;
}

export function countSentChars({
  system,
  messages,
}: { system: string; messages: readonly StreamMessage[] }): number {
  return messages.reduce(
    (sum, { content }) =>
      sum + (typeof content === 'string' ? content : JSON.stringify(content)).length,
    system.length,
  );
}

export function billReportedUsage(pricedModel: PricedModel, usage: StreamUsage): TurnBill {
  // Charged for some of its requests only: the others take their price from the table.
  if (usage.costUsd === undefined && usage.requests?.some(({ costUsd }) => costUsd !== undefined)) {
    return addBills(usage.requests.map((request) => billReportedUsage(pricedModel, request)));
  }
  const { calcCost, provider, model } = pricedModel;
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

/** What a call has cost, however it ended, or until now while it still runs. */
export function billCall(model: PricedModel, call: ModelCall): TurnBill {
  if (call.usage) return billReportedUsage(model, call.usage);
  return call.hasAnswered ? billInterruptedCall(model, call) : NOTHING_BILLED;
}

/** Several calls to the same model as one bill, as uncertain as the least certain of them. */
export function addBills(bills: readonly TurnBill[]): TurnBill {
  const billed = bills.filter((bill) => bill !== NOTHING_BILLED);
  const total = (count: (bill: TurnBill) => number | undefined) =>
    billed.reduce((sum, bill) => sum + (count(bill) ?? 0), 0);
  const cost = total((bill) => Number(bill.costUsd));

  const has = (status: TurnBill['costStatus']) => billed.some((bill) => bill.costStatus === status);
  // The model is not free when one call has a cost, so a call without one has no price.
  const lacksPrice =
    cost > 0 && billed.some((bill) => Number(bill.costUsd) === 0 && bill.costStatus === undefined);
  let costStatus: TurnBill['costStatus'];
  if (lacksPrice || has('unknown')) costStatus = 'unknown';
  else if (has('estimated')) costStatus = 'estimated';
  else if (billed.length > 0 && !has(undefined)) costStatus = 'known';

  return {
    promptTokens: total((bill) => bill.promptTokens),
    completionTokens: total((bill) => bill.completionTokens),
    cacheReadTokens: total((bill) => bill.cacheReadTokens),
    cacheWriteTokens: total((bill) => bill.cacheWriteTokens),
    costUsd: cost.toFixed(6),
    ...(costStatus === undefined ? {} : { costStatus }),
  };
}
