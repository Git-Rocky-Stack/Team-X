/** What a model call is billed at, with the app's own price table. */

import { describe, expect, it } from 'vitest';

import { createCallPricing, createPriceKnowledge } from '../boot/cost.js';

import {
  NOTHING_BILLED,
  type PricedModel,
  addBills,
  billCall,
  billReportedUsage,
} from './turn-bill.js';

const calcCost = createCallPricing(createPriceKnowledge(() => false));
/** 1,000 tokens in and 1,000 out cost $0.018. */
const listed: PricedModel = { calcCost, provider: 'openrouter', model: 'claude-sonnet-4-6' };
const unlisted: PricedModel = { calcCost, provider: 'openrouter', model: 'new-model' };
const local: PricedModel = { calcCost, provider: 'ollama-local', model: 'llama' };

const request = (costUsd?: number) => ({
  promptTokens: 1000,
  completionTokens: 1000,
  ...(costUsd === undefined ? {} : { costUsd }),
});
const turn = (...costs: Array<number | undefined>) => ({
  promptTokens: 1000 * costs.length,
  completionTokens: 1000 * costs.length,
  requests: costs.map(request),
});

describe('a turn of several requests', () => {
  it.each([
    ['first', turn(0.012, undefined)],
    ['last', turn(undefined, 0.012)],
  ])('adds the table price of a request without a charge: the %s was charged', (_which, usage) => {
    expect(billReportedUsage(listed, usage)).toMatchObject({
      promptTokens: 2000,
      completionTokens: 2000,
      costUsd: '0.030000',
    });
    expect(billReportedUsage(listed, usage).costStatus).toBeUndefined();
  });

  it('says that the price is unknown when a request has neither a charge nor a price', () => {
    expect(billReportedUsage(unlisted, turn(0.012, undefined))).toMatchObject({
      costUsd: '0.012000',
      costStatus: 'unknown',
    });
  });

  it('takes a charge of zero as a charge', () => {
    expect(billReportedUsage(listed, turn(0, undefined)).costUsd).toBe('0.018000');
    expect(billReportedUsage(unlisted, { ...turn(0, 0), costUsd: 0 })).toMatchObject({
      costUsd: '0.000000',
      costStatus: 'known',
    });
  });

  it('uses the table alone when nothing was charged', () => {
    expect(billReportedUsage(listed, turn(undefined, undefined)).costUsd).toBe('0.036000');
  });
});

describe('a call that did not report its usage', () => {
  const call = { usage: null, hasAnswered: true, sentChars: 4000, receivedChars: 4000 };

  it('is estimated from its text once the model has answered', () => {
    expect(billCall(listed, call)).toEqual({
      promptTokens: 1000,
      completionTokens: 1000,
      costUsd: '0.018000',
      costStatus: 'estimated',
    });
    expect(billCall(local, call)).toMatchObject({ promptTokens: 1000, costUsd: '0.000000' });
  });

  it('costs nothing before the model has answered', () => {
    expect(billCall(listed, { ...call, hasAnswered: false })).toBe(NOTHING_BILLED);
  });
});

describe('several calls as one bill', () => {
  const priced = billReportedUsage(listed, request());

  it('adds up tokens and costs', () => {
    expect(addBills([priced, priced])).toMatchObject({ promptTokens: 2000, costUsd: '0.036000' });
    expect(addBills([])).toMatchObject({ promptTokens: 0, costUsd: '0.000000' });
  });

  it('is as uncertain as its least certain call', () => {
    const estimated = billCall(listed, {
      usage: null,
      hasAnswered: true,
      sentChars: 4,
      receivedChars: 4,
    });
    const charged = billReportedUsage(unlisted, request(0.5));
    const unpriced = billReportedUsage(unlisted, request());
    expect(addBills([priced, estimated]).costStatus).toBe('estimated');
    expect(addBills([charged, unpriced, estimated]).costStatus).toBe('unknown');
    expect(addBills([charged, charged]).costStatus).toBe('known');
    expect(addBills([charged, NOTHING_BILLED]).costStatus).toBe('known');
  });
});
