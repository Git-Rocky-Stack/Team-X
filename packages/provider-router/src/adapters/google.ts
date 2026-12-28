/** Google Gemini adapter. */

import { createGoogle } from '@ai-sdk/google';

import { requireText } from '../adapter-options.js';
import { makeSdkStream } from '../sdk-stream.js';
import type { ProviderStreamFn } from '../stream.js';

export interface GoogleAdapterOptions {
  apiKey: string;
  /** Model id, e.g. `gemini-3.5-flash-lite`. */
  model: string;
  baseURL?: string;
}

export function makeGoogleStream(options: GoogleAdapterOptions): ProviderStreamFn {
  const { apiKey, model, baseURL } = options;
  requireText('google', 'apiKey', apiKey);
  requireText('google', 'model', model);

  return makeSdkStream({ model: createGoogle({ apiKey, baseURL })(model) });
}
