/**
 * Anthropic adapter. The API key comes from the OS keychain through the
 * desktop's provider factory, never from the environment.
 */

import { createAnthropic } from '@ai-sdk/anthropic';

import { type RequestOptions, requireText } from '../adapter-options.js';
import { makeSdkStream } from '../sdk-stream.js';
import type { ProviderStreamFn } from '../stream.js';

export interface AnthropicAdapterOptions extends RequestOptions {
  apiKey: string;
  /** Model id, e.g. `claude-haiku-5-5`. */
  model: string;
  /** For a proxy or gateway. Defaults to Anthropic's API. */
  baseURL?: string;
  /**
   * Caches the prompt up to and including the system prompt, tools included, so
   * that repeating it within five minutes costs a fraction. On by default.
   */
  enablePromptCache?: boolean;
}

export function makeAnthropicStream(options: AnthropicAdapterOptions): ProviderStreamFn {
  const { apiKey, model, baseURL, fetch, enablePromptCache = true } = options;
  requireText('anthropic', 'apiKey', apiKey);
  requireText('anthropic', 'model', model);

  const provider = createAnthropic({ apiKey, baseURL, fetch });
  return makeSdkStream({
    model: provider(model),
    ...(enablePromptCache
      ? { systemOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } } }
      : {}),
  });
}
