/** Every adapter, through the real AI SDK, against what its provider sends. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProviderStreamFn } from '../stream.js';
import {
  ANTHROPIC_REPLIES,
  ARGS,
  GEMINI_REPLIES,
  RESPONSES_REPLIES,
  type Replies,
  chatReplies,
  run,
  serve,
} from '../testing/wire.js';
import { buildProviderTools } from '../tools.js';

import { makeAnthropicStream } from './anthropic.js';
import { makeFireworksStream } from './fireworks.js';
import { makeGoogleStream } from './google.js';
import { makeGroqStream } from './groq.js';
import { makeOllamaStream } from './ollama.js';
import { makeOpenAICompatStream } from './openai-compat.js';
import { makeOpenAIStream } from './openai.js';
import { makeOpenRouterStream } from './openrouter.js';
import { makeTogetherStream } from './together.js';

const auth = { apiKey: 'test-key', model: 'test-model' };
const bearer = { authorization: 'Bearer test-key' };
const own = 'http://localhost:1234/v1';

interface Case {
  make: (options: typeof auth & { fetch?: typeof fetch }) => ProviderStreamFn;
  replies: Replies;
  url: string;
  headers?: Record<string, string>;
}

const PROVIDERS: Record<string, Case> = {
  OpenAI: {
    make: makeOpenAIStream,
    replies: RESPONSES_REPLIES,
    url: 'https://api.openai.com/v1/responses',
    headers: bearer,
  },
  'OpenAI through a proxy': {
    make: (options) => makeOpenAIStream({ ...options, baseURL: own }),
    replies: chatReplies(),
    url: `${own}/chat/completions`,
    headers: bearer,
  },
  'OpenAI-compatible': {
    make: (options) => makeOpenAICompatStream({ ...options, baseURL: own }),
    replies: chatReplies(),
    url: `${own}/chat/completions`,
    headers: bearer,
  },
  Together: {
    make: makeTogetherStream,
    replies: chatReplies(),
    url: 'https://api.together.xyz/v1/chat/completions',
    headers: bearer,
  },
  Fireworks: {
    make: makeFireworksStream,
    replies: chatReplies(),
    url: 'https://api.fireworks.ai/inference/v1/chat/completions',
    headers: bearer,
  },
  Groq: {
    make: makeGroqStream,
    replies: chatReplies(),
    url: 'https://api.groq.com/openai/v1/chat/completions',
    headers: bearer,
  },
  OpenRouter: {
    make: makeOpenRouterStream,
    replies: chatReplies(),
    url: 'https://openrouter.ai/api/v1/chat/completions',
    headers: bearer,
  },
  Anthropic: {
    make: makeAnthropicStream,
    replies: ANTHROPIC_REPLIES,
    url: 'https://api.anthropic.com/v1/messages',
    headers: { 'x-api-key': 'test-key' },
  },
  Google: {
    make: makeGoogleStream,
    replies: GEMINI_REPLIES,
    url: 'https://generativelanguage.googleapis.com/v1beta/models/test-model:streamGenerateContent?alt=sse',
    headers: { 'x-goog-api-key': 'test-key' },
  },
  Ollama: {
    make: ({ model, fetch }) => makeOllamaStream({ model, fetch }),
    replies: chatReplies(),
    url: 'http://localhost:11434/v1/chat/completions',
  },
};

const readFile = (execute?: () => Promise<unknown>) =>
  buildProviderTools([
    {
      name: 'read_file',
      description: 'Read a file.',
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
      execute,
    },
  ]);

afterEach(() => vi.unstubAllGlobals());

describe.each(Object.entries(PROVIDERS))('%s', (_name, { make, replies, url, headers = {} }) => {
  it('sends the prompt to the right address with the key', async () => {
    const sent = serve(replies.text);
    await run(make(auth));

    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(url);
    expect(Object.fromEntries(sent[0]?.headers ?? [])).toMatchObject(headers);
    const body = JSON.stringify(sent[0]?.body);
    expect(body).toContain('Be brief.');
    expect(body).toContain('Hello');
  });

  it('leaves sampling to the provider, since current models refuse a temperature', async () => {
    const sent = serve(replies.text);
    await run(make(auth));
    expect(JSON.stringify(sent[0]?.body)).not.toContain('temperature');
  });

  it('reads streamed text and token counts, with cached input apart', async () => {
    serve(replies.text);
    const { text, usage, error } = await run(make(auth));
    expect(error).toBeUndefined();
    expect(text).toBe('Hello');
    expect(usage).toMatchObject({ promptTokens: 12, completionTokens: 3, cachedInputTokens: 5 });
  });

  it('runs a tool, gives the model its result and adds up both requests', async () => {
    const execute = vi.fn(async () => ({ success: true, text: 'contents' }));
    const sent = serve(replies.tool, replies.text);
    const seen = await run(make(auth), { tools: readFile(execute), maxSteps: 2 });

    expect(seen.error).toBeUndefined();
    expect(seen.calls).toEqual([{ toolName: 'read_file', args: ARGS }]);
    expect(execute).toHaveBeenCalledWith(ARGS, expect.anything());
    expect(seen.results).toEqual([
      { toolName: 'read_file', result: { success: true, text: 'contents' } },
    ]);
    expect(seen.text).toBe('Hello');
    expect(seen.usage).toMatchObject({ promptTokens: 24, completionTokens: 6 });
    expect(JSON.stringify(sent[1]?.body)).toContain('contents');
  });

  it('moves a system note out of the conversation, where most models refuse one', async () => {
    const sent = serve(replies.text);
    const { error } = await run(make(auth), {
      messages: [
        { role: 'user', content: 'Hello' },
        { role: 'system', content: 'The ticket was closed.' },
        { role: 'user', content: 'What now?' },
      ],
    });
    expect(error).toBeUndefined();
    const body = JSON.stringify(sent[0]?.body);
    expect(body).toMatch(/Be brief\..*The ticket was closed\./);
    const { messages, input, contents } = sent[0]?.body as Record<string, { role: string }[]>;
    const later = (messages ?? input ?? contents ?? []).slice(1);
    expect(later.map(({ role }) => role)).not.toContain('system');
  });

  it('continues from tool calls and results that the caller kept', async () => {
    const sent = serve(replies.text);
    const { error } = await run(make(auth), {
      tools: readFile(),
      messages: [
        { role: 'user', content: 'Hello' },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Reading it.' },
            { type: 'tool-call', toolCallId: 'call_1', toolName: 'read_file', args: ARGS },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_1',
              toolName: 'read_file',
              result: 'contents',
            },
          ],
        },
      ],
    });
    expect(error).toBeUndefined();
    const body = JSON.stringify(sent[0]?.body);
    expect(body).toContain('Reading it.');
    expect(body).toContain('notes.md');
    expect(body).toContain('contents');
  });

  it('fails when the connection closes before the reply is complete', async () => {
    const [firstEvents = ''] = replies.text.split(/(?<=Hel[^\n]*\n\n)/);
    serve(firstEvents.replace('"finishReason":"STOP",', ''));
    const { text, usage, error } = await run(make(auth));
    expect(text).toMatch(/^Hel/);
    expect(error).toBeInstanceOf(Error);
    expect(usage).toBeUndefined();
  });

  it('fails with the message of a refused request', async () => {
    const refusal = JSON.stringify({
      type: 'error',
      error: { type: 'authentication_error', code: 401, status: 'X', message: 'Key not accepted' },
    });
    serve(new Response(refusal, { status: 401, headers: { 'content-type': 'application/json' } }));
    const { error, usage } = await run(make(auth));
    expect(error).toMatchObject({ message: expect.stringContaining('Key not accepted') });
    expect(usage).toBeUndefined();
  });

  it('refuses to be built without a model', () => {
    expect(() => make({ ...auth, model: ' ' })).toThrow(/model is required/);
  });
});

describe('a missing key', () => {
  const withKey = Object.entries(PROVIDERS).filter(([, { headers }]) => headers);
  it.each(withKey)('stops %s from being built', (_name, { make }) => {
    expect(() => make({ ...auth, apiKey: '' })).toThrow(/apiKey is required/);
  });
});

describe('token counts', () => {
  it('asks for them, which OpenAI-shaped servers send only on request', async () => {
    for (const make of [makeTogetherStream, makeFireworksStream]) {
      const sent = serve(chatReplies().text);
      await run(make(auth));
      expect(sent[0]?.body.stream_options).toEqual({ include_usage: true });
    }
  });

  it('are said to be missing when a server sends none, and are never NaN', async () => {
    serve(chatReplies({ withUsage: false }).text);
    const { usage, requests } = await run(makeOpenAICompatStream({ ...auth, baseURL: own }));
    expect(usage).toEqual({ promptTokens: 0, completionTokens: 0 });
    expect(requests).toEqual([null]);
  });

  it('are not missing when only the charge was sent', async () => {
    serve(chatReplies({ withUsage: true, cost: 0 }).text);
    const { requests } = await run(makeOpenRouterStream(auth));
    expect(requests).toEqual([expect.objectContaining({ costUsd: 0 })]);
  });
});

describe('several requests in one turn', () => {
  it('are also counted one by one, because the price depends on each prompt', async () => {
    const { tool, text } = chatReplies();
    serve(tool, text, text);
    const stream = makeGroqStream(auth);
    const tools = readFile(async () => 'contents');
    const two = await run(stream, { tools, maxSteps: 2 });
    expect(two.usage).toMatchObject({
      promptTokens: 24,
      requests: [{ promptTokens: 12 }, { promptTokens: 12 }],
    });
    const one = await run(stream);
    expect(one.usage).not.toHaveProperty('requests');
  });
});

describe('OpenRouter', () => {
  it('reports what it charged for all requests of the turn', async () => {
    const { tool, text } = chatReplies({ cost: 0.25 });
    const sent = serve(tool, text);
    const { usage } = await run(makeOpenRouterStream(auth), {
      tools: readFile(async () => 'contents'),
      maxSteps: 2,
    });
    expect(usage?.costUsd).toBe(0.5);
    expect(sent[0]?.body.stream_options).toEqual({ include_usage: true });
  });

  it('takes a charge below zero for none, so that it lowers no other', async () => {
    serve(chatReplies({ withUsage: true, cost: -1 }).text);
    const { usage } = await run(makeOpenRouterStream(auth));
    expect(usage?.promptTokens).toBe(12);
    expect(usage).not.toHaveProperty('costUsd');
  });

  it.each([
    ['first', [0.012, undefined]],
    ['last', [undefined, 0.012]],
    ['free', [0, undefined]],
  ])('gives no total when only one request is charged: %s', async (_which, costs) => {
    const [first, last] = costs.map((cost) => chatReplies({ cost }));
    serve(first?.tool ?? '', last?.text ?? '');
    const { usage } = await run(makeOpenRouterStream(auth), {
      tools: readFile(async () => 'contents'),
      maxSteps: 2,
    });
    expect(usage).not.toHaveProperty('costUsd');
    expect(usage?.requests?.map(({ costUsd }) => costUsd)).toEqual(costs);
  });

  it('leaves the cost out when it reports none', async () => {
    serve(chatReplies().text);
    const { usage } = await run(makeOpenRouterStream(auth));
    expect(usage).not.toHaveProperty('costUsd');
  });
});

describe('an OpenAI-compatible server', () => {
  it('needs an address', () => {
    for (const baseURL of ['', undefined as unknown as string]) {
      expect(() => makeOpenAICompatStream({ ...auth, baseURL })).toThrow(/baseURL is required/);
    }
  });
});

describe('OpenAI', () => {
  it('is told not to keep the conversation', async () => {
    const sent = serve(RESPONSES_REPLIES.text);
    await run(makeOpenAIStream(auth));
    expect(sent[0]?.body.store).toBe(false);
  });
});

describe('Ollama', () => {
  it.each([
    ['http://192.168.1.9:11434/api', 'http://192.168.1.9:11434/v1/chat/completions'],
    ['http://192.168.1.9:11434/api/', 'http://192.168.1.9:11434/v1/chat/completions'],
    ['http://192.168.1.9:11434', 'http://192.168.1.9:11434/v1/chat/completions'],
    ['http://192.168.1.9:11434/v1', 'http://192.168.1.9:11434/v1/chat/completions'],
    ['https://home.example/ollama/api', 'https://home.example/ollama/v1/chat/completions'],
  ])('reaches the server stored as %s', async (baseURL, url) => {
    const sent = serve(chatReplies().text);
    await run(makeOllamaStream({ model: 'llama3.1:8b', baseURL }));
    expect(sent[0]?.url).toBe(url);
    expect(sent[0]?.headers.has('authorization')).toBe(false);
  });

  it('stops a hosted model after one round of tools', async () => {
    const { tool } = chatReplies();
    const sent = serve(tool, tool, tool);
    const { error } = await run(makeOllamaStream({ model: 'gpt-oss:120b-cloud' }), {
      tools: readFile(async () => 'contents'),
      maxSteps: 5,
    });
    expect(error).toBeUndefined();
    expect(sent).toHaveLength(2);
  });
});

describe('Anthropic', () => {
  const cached = (body: Record<string, unknown> | undefined) =>
    JSON.stringify(body?.system).includes('"cache_control":{"type":"ephemeral"}');

  it('caches the system prompt unless told not to', async () => {
    const sent = serve(ANTHROPIC_REPLIES.text, ANTHROPIC_REPLIES.text);
    await run(makeAnthropicStream(auth));
    await run(makeAnthropicStream({ ...auth, enablePromptCache: false }));
    expect(sent.map(({ body }) => cached(body))).toEqual([true, false]);
  });

  it('keeps system notes out of the cached part, so a new one costs nothing extra', async () => {
    const sent = serve(ANTHROPIC_REPLIES.text);
    await run(makeAnthropicStream(auth), {
      messages: [
        { role: 'system', content: 'The ticket was closed.' },
        { role: 'user', content: 'What now?' },
      ],
    });
    expect(sent[0]?.body.system).toEqual([
      { type: 'text', text: 'Be brief.', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'The ticket was closed.' },
    ]);
  });

  it('counts tokens written to and read from the cache over all steps', async () => {
    const request = {
      promptTokens: 12,
      completionTokens: 3,
      cachedInputTokens: 5,
      cacheWriteTokens: 7,
    };
    serve(ANTHROPIC_REPLIES.tool, ANTHROPIC_REPLIES.text);
    const { usage } = await run(makeAnthropicStream(auth), {
      tools: readFile(async () => 'contents'),
      maxSteps: 2,
    });
    expect(usage).toEqual({
      promptTokens: 24,
      completionTokens: 6,
      cachedInputTokens: 10,
      cacheWriteTokens: 14,
      requests: [request, request],
    });
  });

  it('hands the reasoning behind a tool call back to the model', async () => {
    const sent = serve(ANTHROPIC_REPLIES.tool, ANTHROPIC_REPLIES.text);
    const { text } = await run(makeAnthropicStream(auth), {
      tools: readFile(async () => 'contents'),
      maxSteps: 2,
    });
    expect(JSON.stringify(sent[1]?.body.messages)).toContain('"signature":"signed"');
    expect(text).not.toContain('Let me see.');
  });
});

describe.each(Object.entries(PROVIDERS))(
  '%s with a fetch of its own',
  (_name, { make, replies }) => {
    const refusal = new Error('Not under this limit.');
    /** Lets the first request out and stops the second one. */
    const onceOnly = () =>
      vi
        .fn<typeof fetch>()
        .mockImplementationOnce((input, init) => fetch(input, init))
        .mockRejectedValue(refusal);

    it('asks it for every request of a turn, and passes its refusal on', async () => {
      const sent = serve(replies.tool, replies.text);
      const guard = onceOnly();
      const seen = await run(make({ ...auth, fetch: guard }), {
        tools: readFile(async () => 'what the file says'),
        maxSteps: 5,
      });

      expect(guard).toHaveBeenCalledTimes(2);
      expect(sent).toHaveLength(1);
      expect(seen.results).toEqual([{ toolName: 'read_file', result: 'what the file says' }]);
      expect(seen.error).toBe(refusal);
    });

    it('asks it again when the SDK repeats a request', async () => {
      const busy = new Response('{}', { status: 503, headers: { 'retry-after-ms': '1' } });
      const sent = serve(busy, replies.text);
      const guard = onceOnly();
      const { error } = await run(make({ ...auth, fetch: guard }));

      expect(guard).toHaveBeenCalledTimes(2);
      expect(sent).toHaveLength(1);
      expect(error).toMatchObject({ lastError: refusal });
    });
  },
);
