/** Groq adapter. */

import { createGroq } from '@ai-sdk/groq';

import { requireText } from '../adapter-options.js';
import { makeSdkStream } from '../sdk-stream.js';
import type { ProviderStreamFn } from '../stream.js';

export interface GroqAdapterOptions {
  apiKey: string;
  /** Model id, e.g. `openai/gpt-oss-20b`. */
  model: string;
  baseURL?: string;
}

export function makeGroqStream(options: GroqAdapterOptions): ProviderStreamFn {
  const { apiKey, model, baseURL } = options;
  requireText('groq', 'apiKey', apiKey);
  requireText('groq', 'model', model);

  return makeSdkStream({ model: createGroq({ apiKey, baseURL })(model) });
}
