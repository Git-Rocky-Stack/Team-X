/** Fireworks AI adapter, through its OpenAI-compatible API. */

import type { RequestOptions } from '../adapter-options.js';
import type { ProviderStreamFn } from '../stream.js';
import { makeKeyedCompatStream } from './openai-compat.js';

const FIREWORKS_BASE_URL = 'https://api.fireworks.ai/inference/v1';

export interface FireworksAdapterOptions extends RequestOptions {
  apiKey: string;
  /** Model id, e.g. `accounts/fireworks/models/glm-5p3-flash`. */
  model: string;
  baseURL?: string;
}

export function makeFireworksStream(options: FireworksAdapterOptions): ProviderStreamFn {
  return makeKeyedCompatStream('fireworks', {
    ...options,
    baseURL: options.baseURL ?? FIREWORKS_BASE_URL,
  });
}
