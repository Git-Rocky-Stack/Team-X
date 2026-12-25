/**
 * What each provider sends over the network, for tests that run an adapter
 * through the real AI SDK. A suite that mocks the SDK cannot notice an SDK that
 * no longer reads its provider's replies.
 */

import { vi } from 'vitest';

import type { ProviderStreamFn, RequestUsage, StreamUsage } from '../stream.js';

// The model "test-model" is unknown to the SDK, which says so on every call.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

export const ARGS = { path: 'notes.md' };

export interface Replies {
  /** "Hello" in two parts. */
  text: string;
  /** One call of `read_file` with `ARGS`. */
  tool: string;
}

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

/** OpenAI's Chat Completions API. A server may leave the token counts out. */
export function chatReplies({
  withUsage = true,
  cost,
}: { withUsage?: boolean; cost?: number } = {}): Replies {
  const usage = {
    prompt_tokens: 17,
    completion_tokens: 3,
    total_tokens: 20,
    prompt_tokens_details: { cached_tokens: 5 },
    cost,
  };
  const counts = withUsage ? { usage, x_groq: { id: 'g1', usage } } : {};
  const reply = (deltas: object[], finish: string) =>
    sse([...deltas.map((delta) => chunk(delta)), chunk({}, finish, counts)], 'data: [DONE]\n\n');
  const call = {
    index: 0,
    id: 'call_1',
    type: 'function',
    function: { name: 'read_file', arguments: JSON.stringify(ARGS) },
  };
  return {
    text: reply([{ role: 'assistant', content: 'Hel' }, { content: 'lo' }], 'stop'),
    tool: reply([{ role: 'assistant', content: null, tool_calls: [call] }], 'tool_calls'),
  };
}

const response = (output: object, deltas: object[]) => {
  const usage = {
    input_tokens: 17,
    input_tokens_details: { cached_tokens: 5 },
    output_tokens: 3,
    output_tokens_details: { reasoning_tokens: 0 },
    total_tokens: 20,
  };
  const base = { id: 'r1', created_at: 1, model: 'test-model' };
  return sse([
    { type: 'response.created', response: base },
    { type: 'response.output_item.added', output_index: 0, item: output },
    ...deltas.map((delta) => ({ output_index: 0, ...delta })),
    {
      type: 'response.output_item.done',
      output_index: 0,
      item: { ...output, status: 'completed' },
    },
    { type: 'response.completed', response: { ...base, usage } },
  ]);
};

/** OpenAI's Responses API. */
export const RESPONSES_REPLIES: Replies = {
  text: response(
    { type: 'message', id: 'm1', role: 'assistant', content: [] },
    ['Hel', 'lo'].map((delta) => ({
      type: 'response.output_text.delta',
      item_id: 'm1',
      content_index: 0,
      delta,
    })),
  ),
  tool: response(
    {
      type: 'function_call',
      id: 'f1',
      call_id: 'call_1',
      name: 'read_file',
      arguments: JSON.stringify(ARGS),
      status: 'in_progress',
    },
    [
      {
        type: 'response.function_call_arguments.delta',
        item_id: 'f1',
        delta: JSON.stringify(ARGS),
      },
    ],
  ),
};

interface AnthropicBlock {
  start: object;
  deltas: object[];
}

const HELLO: AnthropicBlock = {
  start: { type: 'text', text: '' },
  deltas: [
    { type: 'text_delta', text: 'Hel' },
    { type: 'text_delta', text: 'lo' },
  ],
};

const THINKING: AnthropicBlock = {
  start: { type: 'thinking', thinking: '', signature: '' },
  deltas: [
    { type: 'thinking_delta', thinking: 'Let me see.' },
    { type: 'signature_delta', signature: 'signed' },
  ],
};

export function anthropicReply(blocks: AnthropicBlock[], stopReason: string): string {
  return sse([
    {
      type: 'message_start',
      message: {
        id: 'm1',
        type: 'message',
        role: 'assistant',
        model: 'test-model',
        content: [],
        stop_reason: null,
        usage: {
          input_tokens: 12,
          output_tokens: 1,
          cache_read_input_tokens: 5,
          cache_creation_input_tokens: 7,
        },
      },
    },
    ...blocks.flatMap(({ start, deltas }, index) => [
      { type: 'content_block_start', index, content_block: start },
      ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })),
      { type: 'content_block_stop', index },
    ]),
    {
      type: 'message_delta',
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: 3 },
    },
    { type: 'message_stop' },
  ]);
}

/** Current Claude models think before they answer unless told otherwise. */
export const ANTHROPIC_REPLIES: Replies = {
  text: anthropicReply([THINKING, HELLO], 'end_turn'),
  tool: anthropicReply(
    [
      THINKING,
      {
        start: { type: 'tool_use', id: 'call_1', name: 'read_file', input: {} },
        deltas: [{ type: 'input_json_delta', partial_json: JSON.stringify(ARGS) }],
      },
    ],
    'tool_use',
  ),
};

export const ANTHROPIC_CUT_SHORT = anthropicReply([HELLO], 'max_tokens');

/** The first words of a reply that has not ended. */
export const ANTHROPIC_START = ANTHROPIC_REPLIES.text.slice(
  0,
  ANTHROPIC_REPLIES.text.lastIndexOf('event: content_block_stop'),
);

export const ANTHROPIC_OVERLOADED = sse([
  { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
]);

const geminiReply = (parts: object[]) =>
  sse([
    {
      candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }],
      usageMetadata: {
        promptTokenCount: 17,
        cachedContentTokenCount: 5,
        candidatesTokenCount: 3,
        totalTokenCount: 20,
      },
    },
  ]);

export const GEMINI_REPLIES: Replies = {
  text: geminiReply([{ text: 'Hel' }, { text: 'lo' }]),
  tool: geminiReply([{ functionCall: { name: 'read_file', args: ARGS } }]),
};

export interface SentRequest {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
  signal: AbortSignal | null | undefined;
}

/** Answers each request with the next reply and records what was sent. */
export function serve(
  ...replies: (string | Response | ReadableStream<Uint8Array>)[]
): SentRequest[] {
  const sent: SentRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL, init: RequestInit = {}) => {
      sent.push({
        url: String(url),
        headers: new Headers(init.headers),
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
        signal: init.signal,
      });
      const reply = replies.shift();
      if (reply === undefined) throw new Error('The test did not expect another request.');
      return reply instanceof Response
        ? reply
        : new Response(reply, { headers: { 'content-type': 'text/event-stream' } });
    }),
  );
  return sent;
}

type StreamArgs = Parameters<ProviderStreamFn>[0];

export async function run(stream: ProviderStreamFn, args: Partial<StreamArgs> = {}) {
  const seen = {
    text: '',
    calls: [] as { toolName: string; args: unknown }[],
    results: [] as { toolName: string; result: unknown }[],
    requests: [] as Array<RequestUsage | null>,
    thinking: '',
    usage: undefined as StreamUsage | undefined,
    cutShort: false,
    error: undefined as unknown,
  };
  try {
    for await (const event of stream({
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Hello' }],
      ...args,
    })) {
      const { delta, thinking, toolCall, toolResult, request, usage, cutShort } = event;
      if (delta !== undefined) seen.text += delta;
      if (thinking !== undefined) seen.thinking += thinking;
      if (request !== undefined) seen.requests.push(request);
      if (toolCall) seen.calls.push({ toolName: toolCall.toolName, args: toolCall.args });
      if (toolResult) {
        seen.results.push({ toolName: toolResult.toolName, result: toolResult.result });
      }
      if (usage) seen.usage = usage;
      if (cutShort) seen.cutShort = true;
    }
  } catch (error) {
    seen.error = error;
  }
  return seen;
}
