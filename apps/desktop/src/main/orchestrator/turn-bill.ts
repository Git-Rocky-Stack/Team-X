/** What a model call cost, ready for its run row: from the usage the provider reported, or estimated. */

import type {
  RequestUsage,
  StreamChunk,
  StreamMessage,
  StreamUsage,
} from '@team-x/provider-router';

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

interface CallInput {
  system: string;
  messages: readonly StreamMessage[];
}

export interface PricedModel {
  calcCost: CostCalculator;
  provider: string;
  model: string;
}

/** The usual rule of thumb for text whose tokens nobody counted. */
const CHARS_PER_TOKEN = 4;

function countSentChars({ system, messages }: CallInput): number {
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

/** For a request whose usage the provider never reported. */
function estimateUsage(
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

/** For a call that the provider turned away. */
export const NOTHING_BILLED: TurnBill = { promptTokens: 0, completionTokens: 0, costUsd: '0' };

export interface CallMeter {
  add(chunk: StreamChunk): void;
  /**
   * What the call has cost until now. Say when it was stopped: the provider
   * then had the question, unlike with a request that it turned away.
   */
  bill(end?: { wasStopped: boolean }): TurnBill;
}

/**
 * Follows one model call, so that it can be billed however it ends. The
 * provider reports the usage of a request when that ends. A call can take
 * several, one for each round of tools; what it has cost is what they reported,
 * plus an estimate for the one that is still open and for any that ended without
 * a count.
 */
export function createCallMeter(model: PricedModel, input: CallInput): CallMeter {
  let usage: StreamUsage | null = null;
  /** One for each request that has ended, estimated where the provider counted nothing. */
  const ended: TurnBill[] = [];
  let isCounted = true;
  const open = { sentChars: countSentChars(input), receivedChars: 0, hasAnswered: false };
  let isOpen = true;
  /** They go out with the next request. */
  let toolResults: string[] = [];

  function receive(text: string): void {
    open.hasAnswered = true;
    open.receivedChars += text.length;
  }

  function endRequest(used: RequestUsage | null): void {
    ended.push(used ? billReportedUsage(model, used) : estimateUsage(model, open));
    if (!used) isCounted = false;
    // Only a round of tools has another request after it, which is sent everything again.
    isOpen = toolResults.length > 0;
    open.sentChars += open.receivedChars + toolResults.join('').length;
    open.receivedChars = 0;
    open.hasAnswered = false;
    toolResults = [];
  }

  return {
    add(chunk) {
      switch (chunk.kind) {
        case 'delta':
        case 'thinking':
          return receive(chunk.delta);
        case 'tool-call':
          return receive(JSON.stringify(chunk.args));
        case 'tool-result':
          toolResults.push(JSON.stringify(chunk.result) ?? '');
          return;
        case 'request':
          return endRequest(chunk.usage);
        case 'done':
          usage = chunk.usage;
      }
    },

    bill({ wasStopped } = { wasStopped: false }) {
      if (usage && isCounted) return billReportedUsage(model, usage);
      const isBilled = open.hasAnswered || (isOpen && wasStopped);
      const bills = isBilled ? [...ended, estimateUsage(model, open)] : ended;
      return bills.length === 0 ? NOTHING_BILLED : addBills(bills);
    },
  };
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
