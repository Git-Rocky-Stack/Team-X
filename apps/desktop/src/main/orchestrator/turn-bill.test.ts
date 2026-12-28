/** What a model call is billed at, with the app's own price table. */

import { describe, expect, it } from 'vitest';

import { createCallPricing, createPriceKnowledge } from '../boot/cost.js';

import {
  NOTHING_BILLED,
  type PricedModel,
  addBills,
  billReportedUsage,
  createCallMeter,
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
  /** 1,000 tokens. */
  const text = 'x'.repeat(4000);
  const meterOf = (model: PricedModel) => createCallMeter(model, { system: text, messages: [] });
  const toolRound = [
    { kind: 'tool-call', toolCallId: 'c', toolName: 'read_file', args: {} },
    { kind: 'tool-result', toolCallId: 'c', toolName: 'read_file', result: text },
  ] as const;

  it('is estimated from its text once the model has answered', () => {
    const [paid, free] = [meterOf(listed), meterOf(local)];
    for (const meter of [paid, free]) meter.add({ kind: 'delta', delta: text });
    expect(paid.bill()).toMatchObject({
      promptTokens: 1000,
      completionTokens: 1000,
      costUsd: '0.018000',
      costStatus: 'estimated',
    });
    expect(free.bill()).toMatchObject({ promptTokens: 1000, costUsd: '0.000000' });
  });

  it('counts what the model thought, although nobody sees it', () => {
    const meter = meterOf(listed);
    meter.add({ kind: 'thinking', delta: text });
    expect(meter.bill()).toMatchObject({ completionTokens: 1000, costStatus: 'estimated' });
  });

  it('costs nothing when it was turned away', () => {
    expect(meterOf(listed).bill()).toBe(NOTHING_BILLED);
  });

  it('costs its question when it was stopped before the answer', () => {
    expect(meterOf(listed).bill({ wasStopped: true })).toMatchObject({
      promptTokens: 1000,
      completionTokens: 0,
      costUsd: '0.003000',
      costStatus: 'estimated',
    });
  });

  it('keeps what its earlier requests reported', () => {
    const meter = meterOf(unlisted);
    for (const chunk of toolRound) meter.add(chunk);
    meter.add({ kind: 'request', usage: request(0.5) });

    // The next request, which was sent the tool result as well, was turned away.
    expect(meter.bill()).toMatchObject({
      promptTokens: 1000,
      completionTokens: 1000,
      costUsd: '0.500000',
      costStatus: 'known',
    });
  });

  it('estimates the request after them with all that it was sent', () => {
    const meter = meterOf(listed);
    for (const chunk of toolRound) meter.add(chunk);
    meter.add({ kind: 'request', usage: request() });
    const sent = Math.ceil((text.length * 2 + '{}'.length + 2) / 4);

    expect(meter.bill({ wasStopped: true }).promptTokens).toBe(1000 + sent);
    meter.add({ kind: 'delta', delta: text });
    expect(meter.bill()).toMatchObject({
      promptTokens: 1000 + sent,
      completionTokens: 2000,
      costStatus: 'estimated',
    });
  });

  it('knows of the next request when a tool had nothing to say', () => {
    const meter = meterOf(listed);
    meter.add(toolRound[0]);
    meter.add({ ...toolRound[1], result: undefined });
    meter.add({ kind: 'request', usage: request() });
    expect(meter.bill({ wasStopped: true }).promptTokens).toBeGreaterThan(2000);
  });

  it('adds no request after a reply that needed none', () => {
    const meter = meterOf(listed);
    meter.add({ kind: 'delta', delta: text });
    meter.add({ kind: 'request', usage: request() });
    expect(meter.bill({ wasStopped: true })).toMatchObject({
      promptTokens: 1000,
      costUsd: '0.018000',
    });
    expect(meter.bill({ wasStopped: true }).costStatus).toBeUndefined();
  });

  it.each([
    ['its only request', [null]],
    ['one of its requests', [request(), null]],
  ])('is estimated when the provider counted nothing in %s', (_which, requests) => {
    const [paid, free, unpriced] = [meterOf(listed), meterOf(local), meterOf(unlisted)];
    for (const meter of [paid, free, unpriced]) {
      for (const usage of requests) {
        meter.add({ kind: 'delta', delta: text });
        meter.add({ kind: 'request', usage });
      }
      meter.add({ kind: 'done', usage: { promptTokens: 0, completionTokens: 0 } });
    }
    expect(paid.bill()).toMatchObject({ costStatus: 'estimated' });
    expect(Number(paid.bill().costUsd)).toBeGreaterThanOrEqual(0.018);
    // The runs repo tells a free model from one without a price.
    for (const meter of [free, unpriced]) {
      expect(Number(meter.bill().costUsd)).toBe(0);
      expect(meter.bill().costStatus).toBeUndefined();
      expect(meter.bill().promptTokens).toBeGreaterThanOrEqual(1000);
    }
  });

  it('takes the usage of the whole turn once that is there', () => {
    const meter = meterOf(listed);
    meter.add({ kind: 'request', usage: request() });
    meter.add({ kind: 'done', usage: turn(undefined) });
    expect(meter.bill()).toEqual(billReportedUsage(listed, turn(undefined)));
  });
});

describe('several calls as one bill', () => {
  const priced = billReportedUsage(listed, request());

  it('adds up tokens and costs', () => {
    expect(addBills([priced, priced])).toMatchObject({ promptTokens: 2000, costUsd: '0.036000' });
    expect(addBills([])).toMatchObject({ promptTokens: 0, costUsd: '0.000000' });
  });

  it('is as uncertain as its least certain call', () => {
    const meter = createCallMeter(listed, { system: 'four', messages: [] });
    meter.add({ kind: 'delta', delta: 'four' });
    const estimated = meter.bill();
    const charged = billReportedUsage(unlisted, request(0.5));
    const unpriced = billReportedUsage(unlisted, request());
    expect(addBills([priced, estimated]).costStatus).toBe('estimated');
    expect(addBills([charged, unpriced, estimated]).costStatus).toBe('unknown');
    expect(addBills([charged, charged]).costStatus).toBe('known');
    expect(addBills([charged, NOTHING_BILLED]).costStatus).toBe('known');
  });
});
