/**
 * Runs each adapter through the real AI SDK against the bytes its provider
 * sends. The per-adapter suites mock the SDK, so they cannot notice an SDK that
 * no longer reads its provider's replies, for example after a Zod upgrade.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProviderStreamFn } from '../stream.js';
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
const ARGS = { path: 'notes.md' };

const sse = (events: object[], end = '') =>
  events
    .map((event) => {
      const name = 'type' in event ? `event: ${event.type}\n` : '';
      return `${name}data: ${JSON.stringify(event)}\n\n`;
    })
    .join('') + end;

const chunk = (delta: object, finish_reason: string | null = null, extra: object = {}) => ({
  id: 'c1',
  object: 'chat.completion.chunk',
  created: 1,
  model: 'test-model',
  choices: [{ index: 0, delta, finish_reason }],
  ...extra,
});

const usage = { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 };

const openAiText = sse(
  [
    chunk({ role: 'assistant', content: 'Hel' }),
    chunk({ content: 'lo' }),
    chunk({}, 'stop', { usage, x_groq: { id: 'g1', usage } }),
  ],
  'data: [DONE]\n\n',
);

const openAiTool = sse(
  [
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          index: 0,
          id: 'call_1',
          type: 'function',
          function: { name: 'read_file', arguments: JSON.stringify(ARGS) },
        },
      ],
    }),
    chunk({}, 'tool_calls', { usage, x_groq: { id: 'g1', usage } }),
  ],
  'data: [DONE]\n\n',
);

const anthropicReply = (block: object, deltas: object[], stop_reason: string) =>
  sse([
    {
      type: 'message_start',
      message: {
        id: 'm1',
        type: 'message',
        role: 'assistant',
        model: 'test-model',
        content: [],
        stop_reason: null,
        usage: { input_tokens: 12, output_tokens: 1, cache_read_input_tokens: 5 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: block },
    ...deltas.map((delta) => ({ type: 'content_block_delta', index: 0, delta })),
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason, stop_sequence: null },
      usage: { output_tokens: 3 },
    },
    { type: 'message_stop' },
  ]);

const geminiReply = (parts: object[]) =>
  sse([
    {
      candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3, totalTokenCount: 15 },
    },
  ]);

const ollamaReply = (messages: object[]) =>
  [
    ...messages.map((message) => ({
      model: 'test-model',
      created_at: '2026-01-01T00:00:00Z',
      message,
      done: false,
    })),
    {
      model: 'test-model',
      created_at: '2026-01-01T00:00:00Z',
      message: { role: 'assistant', content: '' },
      done: true,
      done_reason: 'stop',
      total_duration: 1,
      load_duration: 1,
      prompt_eval_count: 12,
      prompt_eval_duration: 1,
      eval_count: 3,
      eval_duration: 1,
    },
  ]
    .map((line) => `${JSON.stringify(line)}\n`)
    .join('');

const openAiShaped = { text: openAiText, tool: openAiTool };

const PROVIDERS: Record<
  string,
  { stream: ProviderStreamFn; replies: { text: string; tool: string } }
> = {
  OpenAI: { stream: makeOpenAIStream(auth), replies: openAiShaped },
  'OpenAI-compatible': {
    stream: makeOpenAICompatStream({ ...auth, baseURL: 'http://localhost:1/v1' }),
    replies: openAiShaped,
  },
  Together: { stream: makeTogetherStream(auth), replies: openAiShaped },
  Fireworks: { stream: makeFireworksStream(auth), replies: openAiShaped },
  Groq: { stream: makeGroqStream(auth), replies: openAiShaped },
  OpenRouter: { stream: makeOpenRouterStream(auth), replies: openAiShaped },
  Anthropic: {
    stream: makeAnthropicStream(auth),
    replies: {
      text: anthropicReply(
        { type: 'text', text: '' },
        [
          { type: 'text_delta', text: 'Hel' },
          { type: 'text_delta', text: 'lo' },
        ],
        'end_turn',
      ),
      tool: anthropicReply(
        { type: 'tool_use', id: 'call_1', name: 'read_file', input: {} },
        [{ type: 'input_json_delta', partial_json: JSON.stringify(ARGS) }],
        'tool_use',
      ),
    },
  },
  Google: {
    stream: makeGoogleStream(auth),
    replies: {
      text: geminiReply([{ text: 'Hel' }, { text: 'lo' }]),
      tool: geminiReply([{ functionCall: { name: 'read_file', args: ARGS } }]),
    },
  },
  Ollama: {
    stream: makeOllamaStream({ model: 'test-model' }),
    replies: {
      text: ollamaReply([
        { role: 'assistant', content: 'Hel' },
        { role: 'assistant', content: 'lo' },
      ]),
      tool: ollamaReply([
        {
          role: 'assistant',
          content: '',
          tool_calls: [{ function: { name: 'read_file', arguments: ARGS } }],
        },
      ]),
    },
  },
};

async function run(stream: ProviderStreamFn, body: string, tools?: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } })),
  );
  let text = '';
  const calls: { toolName: string; args: unknown }[] = [];
  let used: { promptTokens: number; completionTokens: number } | undefined;
  for await (const part of stream({
    system: 'Be brief.',
    messages: [{ role: 'user', content: 'Hello' }],
    ...(tools ? { tools } : {}),
  })) {
    if ('delta' in part) text += part.delta;
    else if ('toolCall' in part) {
      calls.push({ toolName: part.toolCall.toolName, args: part.toolCall.args });
    } else if ('done' in part) used = part.usage;
  }
  return { text, calls, used };
}

afterEach(() => vi.unstubAllGlobals());

describe.each(Object.entries(PROVIDERS))('%s replies', (_name, { stream, replies }) => {
  it('reads streamed text and token counts', async () => {
    const { text, used } = await run(stream, replies.text);
    expect(text).toBe('Hello');
    expect(used).toMatchObject({ promptTokens: 12, completionTokens: 3 });
  });

  it('reads a tool call and runs the tool', async () => {
    const execute = vi.fn(async () => 'contents');
    const tools = buildProviderTools([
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
    const { calls } = await run(stream, replies.tool, tools);
    expect(calls).toEqual([{ toolName: 'read_file', args: ARGS }]);
    expect(execute).toHaveBeenCalledWith(ARGS, expect.anything());
  });
});
