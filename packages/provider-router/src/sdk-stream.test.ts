/** What every adapter does with failures, cancelling and tools. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeAnthropicStream } from './adapters/anthropic.js';
import {
  ANTHROPIC_CUT_SHORT,
  ANTHROPIC_OVERLOADED,
  ANTHROPIC_REPLIES,
  ANTHROPIC_START,
  anthropicReply,
  run,
  serve,
} from './testing/wire.js';
import { buildProviderTools } from './tools.js';

const stream = makeAnthropicStream({ apiKey: 'test-key', model: 'test-model' });
const question = { system: 'Be brief.', messages: [{ role: 'user' as const, content: 'Hello' }] };

const readFile = (execute?: () => Promise<unknown>) =>
  buildProviderTools([
    { name: 'read_file', description: 'Read a file.', inputSchema: { type: 'object' }, execute },
  ]);

/** A reply whose first words arrive and whose end never does. */
const unfinishedReply = () =>
  new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new TextEncoder().encode(ANTHROPIC_START)),
  });

async function drain(reply: AsyncIterable<unknown>) {
  for await (const _ of reply);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a provider that fails in the middle of a reply', () => {
  it('fails the turn instead of ending it as complete', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    serve(ANTHROPIC_START + ANTHROPIC_OVERLOADED);
    const { text, usage, error } = await run(stream);
    expect(text).toBe('Hello');
    expect(error).toMatchObject({ message: expect.stringContaining('Overloaded') });
    expect(usage).toBeUndefined();
    expect(log).not.toHaveBeenCalled();
  });

  it('fails the turn when the connection ends early', async () => {
    serve(ANTHROPIC_START);
    const { usage, error } = await run(stream);
    expect(error).toMatchObject({ message: expect.stringMatching(/connection closed/) });
    expect(usage).toBeUndefined();
  });
});

describe('a model that declines', () => {
  it('fails the turn and says so', async () => {
    serve(anthropicReply([], 'refusal'));
    const { error } = await run(stream);
    expect(error).toMatchObject({ message: expect.stringMatching(/declined/) });
  });
});

describe('what a turn used until it failed', () => {
  const used = {
    promptTokens: 12,
    completionTokens: 3,
    cachedInputTokens: 5,
    cacheWriteTokens: 7,
  };

  it('is known for every request that had ended', async () => {
    serve(ANTHROPIC_REPLIES.tool, ANTHROPIC_START + ANTHROPIC_OVERLOADED);
    const { requests, usage, error } = await run(stream, {
      tools: readFile(async () => 'contents'),
      maxSteps: 2,
    });
    expect(error).toBeDefined();
    expect(usage).toBeUndefined();
    expect(requests).toEqual([used]);
  });

  it('is known when the model declines', async () => {
    serve(anthropicReply([], 'refusal'));
    expect((await run(stream)).requests).toEqual([used]);
  });

  it('is not taken from a request that broke off, which counted only in part', async () => {
    serve(ANTHROPIC_START);
    expect((await run(stream)).requests).toEqual([]);
  });

  it('includes what the model thought', async () => {
    serve(ANTHROPIC_REPLIES.text);
    expect(await run(stream)).toMatchObject({ thinking: 'Let me see.', text: 'Hello' });
  });
});

describe('a reply that reaches the output limit', () => {
  it('ends with its token counts and says that it was cut short', async () => {
    serve(ANTHROPIC_CUT_SHORT, ANTHROPIC_REPLIES.text);
    expect(await run(stream)).toMatchObject({
      text: 'Hello',
      usage: { completionTokens: 3 },
      cutShort: true,
    });
    expect(await run(stream)).toMatchObject({ cutShort: false });
  });
});

describe('cancelling', () => {
  it('ends the turn with an abort and closes the request', async () => {
    const sent = serve(unfinishedReply());
    const controller = new AbortController();
    const reply = stream({ ...question, signal: controller.signal });
    expect(await reply.next()).toMatchObject({ value: { thinking: 'Let me see.' } });
    expect(await reply.next()).toMatchObject({ value: { delta: 'Hel' } });
    controller.abort();
    await expect(drain(reply)).rejects.toMatchObject({ name: 'AbortError' });
    expect(sent[0]?.signal?.aborted).toBe(true);
  });

  it('never asks the provider once the caller has given up', async () => {
    const sent = serve(ANTHROPIC_REPLIES.text);
    const { error } = await run(stream, { signal: AbortSignal.abort() });
    expect(error).toMatchObject({ name: 'AbortError' });
    expect(sent.every(({ signal }) => signal?.aborted)).toBe(true);
  });

  it('keeps the reason of a time limit', async () => {
    serve(unfinishedReply());
    const reason = new Error('No reply for 60 seconds.');
    const controller = new AbortController();
    const reply = stream({ ...question, signal: controller.signal });
    await reply.next();
    controller.abort(reason);
    await expect(drain(reply)).rejects.toBe(reason);
  });

  it('closes the request when the reader stops early', async () => {
    const sent = serve(unfinishedReply());
    for await (const { delta } of stream(question)) {
      if (delta === 'Hel') break;
    }
    expect(sent[0]?.signal?.aborted).toBe(true);
  });
});

describe('tools', () => {
  it('reports a tool that threw as a failed result, and the model goes on', async () => {
    const sent = serve(ANTHROPIC_REPLIES.tool, ANTHROPIC_REPLIES.text);
    const { results, text, error } = await run(stream, {
      tools: readFile(async () => {
        throw new Error('No such file');
      }),
      maxSteps: 2,
    });
    expect(results).toEqual([
      { toolName: 'read_file', result: { success: false, error: 'No such file' } },
    ]);
    expect(JSON.stringify(sent[1]?.body)).toContain('No such file');
    expect(text).toBe('Hello');
    expect(error).toBeUndefined();
  });

  // The limit for a silent provider rests until then.
  it.each(['read_file', 'other'])(
    'ends a request only when its tools have ended, with %s on offer',
    async (name) => {
      serve(ANTHROPIC_REPLIES.tool);
      const order: string[] = [];
      const tools = buildProviderTools([
        {
          name,
          description: 'Takes a while.',
          inputSchema: { type: 'object' },
          execute: () => new Promise((resolve) => setTimeout(resolve, 30, 'contents')),
        },
      ]);
      for await (const event of stream({ ...question, tools })) {
        if (event.toolCall) order.push('call');
        if (event.toolResult) order.push('result');
        if (event.request !== undefined) order.push('request');
      }
      expect(order).toEqual(['call', 'result', 'request']);
    },
  );

  it('leaves a tool without execute to the caller', async () => {
    serve(ANTHROPIC_REPLIES.tool);
    const { calls, results, usage, error } = await run(stream, { tools: readFile() });
    expect(calls).toHaveLength(1);
    expect(results).toEqual([]);
    expect(usage).toBeDefined();
    expect(error).toBeUndefined();
  });

  it('stops after the rounds the caller allows, one by default', async () => {
    const sent = serve(ANTHROPIC_REPLIES.tool, ANTHROPIC_REPLIES.tool, ANTHROPIC_REPLIES.tool);
    await run(stream, { tools: readFile(async () => 'contents') });
    expect(sent).toHaveLength(1);
    await run(stream, { tools: readFile(async () => 'contents'), maxSteps: 2 });
    expect(sent).toHaveLength(3);
  });

  it('sends a result that JSON cannot hold', async () => {
    const sent = serve(ANTHROPIC_REPLIES.text);
    const result = { at: new Date(0), missing: undefined, size: Number.NaN };
    const { error } = await run(stream, {
      messages: [
        ...question.messages,
        {
          role: 'assistant',
          content: [{ type: 'tool-call', toolCallId: 'c', toolName: 'read_file', args: {} }],
        },
        {
          role: 'tool',
          content: [{ type: 'tool-result', toolCallId: 'c', toolName: 'read_file', result }],
        },
      ],
    });
    expect(error).toBeUndefined();
    expect(JSON.stringify(sent[0]?.body)).toContain('1970-01-01');
  });
});
