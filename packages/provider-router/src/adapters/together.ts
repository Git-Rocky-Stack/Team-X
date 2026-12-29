/** Together AI adapter, through its OpenAI-compatible API. */

import type { RequestOptions } from '../adapter-options.js';
import type { ProviderStreamFn } from '../stream.js';
import { makeKeyedCompatStream } from './openai-compat.js';

const TOGETHER_BASE_URL = 'https://api.together.xyz/v1';

export interface TogetherAdapterOptions extends RequestOptions {
  apiKey: string;
  /** Model id, e.g. `zai-org/GLM-5.3-Flash`. */
  model: string;
  baseURL?: string;
}

export function makeTogetherStream(options: TogetherAdapterOptions): ProviderStreamFn {
  return makeKeyedCompatStream('together', {
    ...options,
    baseURL: options.baseURL ?? TOGETHER_BASE_URL,
  });
}
