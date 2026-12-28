/**
 * Any server that speaks OpenAI's Chat Completions API: LM Studio, vLLM,
 * LocalAI, a llama.cpp server. Together, Fireworks and Ollama build on it.
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { type RequestOptions, requireText } from '../adapter-options.js';
import { type SdkStreamSettings, makeSdkStream } from '../sdk-stream.js';
import type { ProviderStreamFn } from '../stream.js';

export interface OpenAICompatAdapterOptions extends RequestOptions {
  apiKey: string;
  /** Model id as the server knows it. */
  model: string;
  baseURL: string;
}

export function makeOpenAICompatStream(options: OpenAICompatAdapterOptions): ProviderStreamFn {
  return makeKeyedCompatStream('openai-compat', options);
}

/** `name` is the adapter named in errors. */
export function makeKeyedCompatStream(
  name: string,
  options: OpenAICompatAdapterOptions,
): ProviderStreamFn {
  requireText(name, 'apiKey', options.apiKey);
  return makeCompatStream(name, options);
}

export function makeCompatStream(
  name: string,
  {
    apiKey,
    model,
    baseURL,
    fetch,
  }: Omit<OpenAICompatAdapterOptions, 'apiKey'> & { apiKey?: string },
  settings: Omit<SdkStreamSettings, 'model'> = {},
): ProviderStreamFn {
  requireText(name, 'model', model);
  requireText(name, 'baseURL', baseURL);

  // Without includeUsage the server sends no token counts for a stream.
  const provider = createOpenAICompatible({ name, apiKey, baseURL, fetch, includeUsage: true });
  return makeSdkStream({ ...settings, model: provider(model) });
}
