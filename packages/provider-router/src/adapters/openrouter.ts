/** OpenRouter adapter: one key for the models of many providers. */

import { createOpenRouter } from '@openrouter/ai-sdk-provider';

import { requireText } from '../adapter-options.js';
import { makeSdkStream } from '../sdk-stream.js';
import type { ProviderStreamFn } from '../stream.js';

export interface OpenRouterAdapterOptions {
  apiKey: string;
  /** Model id, e.g. `meta-llama/llama-3.3-70b-instruct`. */
  model: string;
}

export function makeOpenRouterStream(options: OpenRouterAdapterOptions): ProviderStreamFn {
  const { apiKey, model } = options;
  requireText('openrouter', 'apiKey', apiKey);
  requireText('openrouter', 'model', model);

  // "strict" asks for token counts and the charge, which "compatible" leaves out.
  const provider = createOpenRouter({ apiKey, compatibility: 'strict' });
  return makeSdkStream({
    model: provider.chat(model),
    readCharge: (metadata) => {
      const { cost } = (metadata?.openrouter?.usage ?? {}) as { cost?: unknown };
      return typeof cost === 'number' && cost >= 0 ? cost : undefined;
    },
  });
}
