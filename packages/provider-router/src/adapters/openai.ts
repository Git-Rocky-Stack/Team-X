/** OpenAI adapter. */

import { createOpenAI } from '@ai-sdk/openai';

import { type RequestOptions, requireText } from '../adapter-options.js';
import { makeSdkStream } from '../sdk-stream.js';
import type { ProviderStreamFn } from '../stream.js';

export interface OpenAIAdapterOptions extends RequestOptions {
  apiKey: string;
  /** Model id, e.g. `gpt-6-luna`. */
  model: string;
  /** For a proxy that speaks OpenAI's Chat Completions API. */
  baseURL?: string;
}

export function makeOpenAIStream(options: OpenAIAdapterOptions): ProviderStreamFn {
  const { apiKey, model, baseURL, fetch } = options;
  requireText('openai', 'apiKey', apiKey);
  requireText('openai', 'model', model);

  const provider = createOpenAI({ apiKey, baseURL, fetch });
  return makeSdkStream({
    // Current models use tools only through the Responses API, which many
    // proxies do not offer.
    model: baseURL === undefined ? provider.responses(model) : provider.chat(model),
    // OpenAI keeps every reply unless told not to.
    requestOptions: { openai: { store: false } },
  });
}
