/** Ollama adapter, through its OpenAI-compatible API. Ollama needs no key. */

import { isOllamaCloudModel } from '@team-x/shared-types';

import type { RequestOptions } from '../adapter-options.js';
import type { ProviderStreamFn } from '../stream.js';
import { withoutTrailingSlashes } from './embed-request.js';
import { makeCompatStream } from './openai-compat.js';

const DEFAULT_HOST = 'http://localhost:11434';

/** A small model can repeat itself without end. */
const MAX_OUTPUT_TOKENS = 16_384;

/** Ollama's hosted models tend to go on calling tools after they have an answer. */
const CLOUD_MAX_STEPS = 2;

export interface OllamaAdapterOptions extends RequestOptions {
  /** Model id, e.g. `llama3.1:8b`. */
  model: string;
  /** The server's address, with or without `/api`. Defaults to this computer. */
  baseURL?: string;
}

export function makeOllamaStream({
  model,
  baseURL,
  fetch,
}: OllamaAdapterOptions): ProviderStreamFn {
  return makeCompatStream(
    'ollama',
    { model, baseURL: `${ollamaServer(baseURL)}/v1`, fetch },
    {
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      ...(isOllamaCloudModel(model) ? { maxStepsLimit: CLOUD_MAX_STEPS } : {}),
    },
  );
}

/** The server that answers a chat. Settings store the address of its own API, which ends in `/api`. */
export const ollamaServer = (baseURL = DEFAULT_HOST): string =>
  withoutTrailingSlashes(baseURL).replace(/\/(api|v1)$/, '');
