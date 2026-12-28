/**
 * The one place that runs a model through the AI SDK. Every adapter builds its
 * provider's model and hands it here, so that errors, cancelling, tool results
 * and token counts behave the same for all of them.
 */

import {
  type JSONValue,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type SystemModelMessage,
  type ToolSet,
  isStepCount,
  streamText,
} from 'ai';

import type {
  ProviderStreamEvent,
  ProviderStreamFn,
  RequestUsage,
  StreamContentPart,
  StreamMessage,
} from './stream.js';

type ProviderOptions = NonNullable<SystemModelMessage['providerOptions']>;

export interface SdkStreamSettings {
  model: LanguageModel;
  /** Sent with every request, for example to turn off storage at the provider. */
  requestOptions?: ProviderOptions;
  /** Attached to the system prompt, for example a cache breakpoint. */
  systemOptions?: ProviderOptions;
  maxOutputTokens?: number;
  /** Reads what the provider charged for one request, if it says. */
  readCharge?: (metadata: ProviderOptions | undefined) => number | undefined;
  /** An upper limit on tool rounds, whatever the caller asks for. */
  maxStepsLimit?: number;
}

/** A tool that threw, in the shape Team-X's own tools use for a failure. */
const toolFailure = (error: unknown) => ({ success: false, error: errorMessage(error) });

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'The provider reported an unknown error.';
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(errorMessage(error), { cause: error });
}

function abortError(signal: AbortSignal | undefined): Error {
  const reason: unknown = signal?.reason;
  return reason instanceof Error ? reason : new DOMException('Aborted', 'AbortError');
}

function toToolOutput(result: unknown) {
  if (typeof result === 'string') return { type: 'text' as const, value: result };
  // A round trip drops what JSON cannot hold, which the SDK would reject.
  const value = JSON.parse(JSON.stringify(result ?? null)) as JSONValue;
  return { type: 'json' as const, value };
}

function toSdkPart(part: StreamContentPart) {
  switch (part.type) {
    case 'text':
      return part;
    case 'tool-call':
      return {
        type: part.type,
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        input: part.args,
      };
    case 'tool-result':
      return {
        type: part.type,
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        output: toToolOutput(part.result),
      };
  }
}

function toSdkMessage({ role, content }: StreamMessage): ModelMessage {
  const parts = typeof content === 'string' ? content : content.map(toSdkPart);
  return { role, content: parts } as ModelMessage;
}

const isSystemNote = ({ role }: StreamMessage) => role === 'system';

const toText = ({ content }: StreamMessage) =>
  typeof content === 'string'
    ? content
    : content.map((part) => (part.type === 'text' ? part.text : '')).join('');

/**
 * Most models refuse a system message inside the conversation, so notes follow
 * the system prompt. Options cover the prompt alone: a cache breakpoint after a
 * note would miss every time the notes change. Without options all of it is one
 * text, because some local models accept a single system message only.
 */
function toInstructions([system = '', ...notes]: string[], providerOptions?: ProviderOptions) {
  if (!providerOptions) return [system, ...notes].join('\n\n');
  return [
    { role: 'system' as const, content: system, providerOptions },
    ...notes.map((content) => ({ role: 'system' as const, content })),
  ];
}

/** Providers may leave a count out; a missing count is 0, never NaN. */
const count = (tokens: number | undefined) => (Number.isFinite(tokens) ? (tokens as number) : 0);

function toUsage({
  inputTokens,
  inputTokenDetails,
  outputTokens,
}: LanguageModelUsage): RequestUsage {
  const { noCacheTokens, cacheReadTokens, cacheWriteTokens } = inputTokenDetails;
  const cached = count(cacheReadTokens) + count(cacheWriteTokens);
  return {
    promptTokens:
      noCacheTokens === undefined ? Math.max(0, count(inputTokens) - cached) : count(noCacheTokens),
    completionTokens: count(outputTokens),
    ...(cacheReadTokens === undefined ? {} : { cachedInputTokens: cacheReadTokens }),
    ...(cacheWriteTokens === undefined ? {} : { cacheWriteTokens }),
  };
}

/** A provider that leaves the counts out has still charged for the request. */
const isCounted = ({ inputTokens, outputTokens }: LanguageModelUsage) =>
  inputTokens !== undefined && outputTokens !== undefined;

/** Undefined unless every request was charged. */
function totalCharge(requests: readonly RequestUsage[]): number | undefined {
  if (requests.length === 0) return undefined;
  return requests.reduce<number | undefined>(
    (sum, { costUsd }) => (sum === undefined || costUsd === undefined ? undefined : sum + costUsd),
    0,
  );
}

export function makeSdkStream(settings: SdkStreamSettings): ProviderStreamFn {
  const { model, requestOptions, systemOptions, maxOutputTokens, readCharge, maxStepsLimit } =
    settings;

  return async function* sdkStream({ system, messages, tools, maxSteps = 1, signal }) {
    // Aborted when the reader stops early, so that the provider stops
    // generating (and charging) for a reply nobody reads.
    const reader = new AbortController();
    const steps = maxStepsLimit === undefined ? maxSteps : Math.min(maxSteps, maxStepsLimit);

    const result = streamText({
      model,
      instructions: toInstructions(
        [system, ...messages.filter(isSystemNote).map(toText)],
        systemOptions,
      ),
      messages: messages.filter((message) => !isSystemNote(message)).map(toSdkMessage),
      abortSignal: signal ? AbortSignal.any([signal, reader.signal]) : reader.signal,
      onError: () => {}, // The loop below throws it; the default prints it.
      ...(requestOptions ? { providerOptions: requestOptions } : {}),
      ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
      ...(tools && Object.keys(tools).length > 0
        ? { tools: tools as ToolSet, stopWhen: isStepCount(steps) }
        : {}),
    });

    const requests: RequestUsage[] = [];
    try {
      for await (const part of result.stream) {
        if (part.type === 'finish-step') {
          const costUsd = readCharge?.(part.providerMetadata);
          const request = {
            ...toUsage(part.usage),
            ...(costUsd === undefined ? {} : { costUsd }),
          };
          requests.push(request);
          if (!hasBrokenOff(part)) {
            yield { request: isCounted(part.usage) || costUsd !== undefined ? request : null };
          }
        }
        const event = toEvent(part, signal);
        if (event?.usage) {
          if (requests.length > 1) event.usage.requests = requests;
          const charged = totalCharge(requests);
          if (charged !== undefined) event.usage.costUsd = charged;
        }
        if (event) yield event;
      }
    } finally {
      reader.abort();
    }
  };
}

/** Whether the connection closed first. OpenRouter's adapter calls that "other", with no reason. */
const hasBrokenOff = ({
  finishReason,
  rawFinishReason,
}: Pick<Extract<SdkStreamPart, { type: 'finish' }>, 'finishReason' | 'rawFinishReason'>) =>
  finishReason === 'interrupted' || (finishReason === 'other' && rawFinishReason === undefined);

function finish(part: Extract<SdkStreamPart, { type: 'finish' }>): ProviderStreamEvent {
  const { finishReason, totalUsage } = part;
  if (finishReason === 'content-filter') {
    throw new Error('The model declined to answer. Rephrase the request or use another model.');
  }
  if (hasBrokenOff(part)) {
    throw new Error('The connection closed before the reply was complete.');
  }
  return {
    done: true,
    usage: toUsage(totalUsage),
    ...(finishReason === 'length' ? { cutShort: true } : {}),
  };
}

type SdkStreamPart = ReturnType<typeof streamText>['stream'] extends AsyncIterable<infer Part>
  ? Part
  : never;

function toEvent(part: SdkStreamPart, signal?: AbortSignal): ProviderStreamEvent | undefined {
  switch (part.type) {
    case 'text-delta':
      return { delta: part.text };
    case 'reasoning-delta':
      // A signature of the reasoning arrives as an empty part.
      return part.text === '' ? undefined : { thinking: part.text };
    case 'tool-call':
      return {
        toolCall: {
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          args: (part.input ?? {}) as Record<string, unknown>,
        },
      };
    case 'tool-result':
      return {
        toolResult: {
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          result: part.output,
        },
      };
    case 'tool-error':
      return {
        toolResult: {
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          result: toolFailure(part.error),
        },
      };
    case 'finish':
      return finish(part);
    case 'abort':
      throw abortError(signal);
    case 'error':
      throw toError(part.error);
  }
}
