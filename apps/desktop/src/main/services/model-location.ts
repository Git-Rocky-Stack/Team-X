/**
 * Where a model of a Local provider really runs.
 *
 * Ollama passes a request for one of its cloud models on to ollama.com, and such a model can have
 * any name: `ollama cp` and a Modelfile give it one. Only the server knows what is behind a name.
 * So it is asked before work goes to it. The questions carry the name of the model, the key of the
 * provider, and nothing else.
 */

import { ollamaServer, withoutTrailingSlashes } from '@team-x/provider-router';
import type { ProviderConfig } from '@team-x/shared-types';

import { parseRecord } from '../db/json-columns.js';

import { redactUrlSecrets, sanitizeEndpointForLog } from './ollama-models.js';

/** On the server that was asked, somewhere else, or nobody can say. */
export type ModelLocation =
  | { at: 'server' }
  | { at: 'elsewhere'; model: string | null; host: string | null }
  | { at: 'unknown'; why: string };

export interface ModelQuestion {
  provider: Pick<ProviderConfig, 'kind' | 'name' | 'baseUrl'>;
  model: string;
  /** What the provider gets with a chat. A proxy may want it with every question. */
  apiKey?: string;
  signal?: AbortSignal;
}

/** A server that has the answer at hand gives it at once. */
const ANSWER_TIMEOUT_MS = 10_000;

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** The server wants the request sent to another address. */
export class RedirectedError extends Error {
  /** Without the path and what follows it, which can hold a secret. */
  readonly target: string | null;

  constructor(from: string, location: string | null) {
    const target = location && URL.canParse(location, from) ? new URL(location, from).origin : null;
    super(`Redirected to ${target ?? 'another address'}.`);
    this.name = 'RedirectedError';
    this.target = target;
  }
}

/** `fetch`, for a request that may reach this server and no other. */
export const fetchWithoutRedirects: typeof fetch = async (input, init) => {
  const response = await fetch(input, { ...init, redirect: 'manual' });
  if (!REDIRECTS.has(response.status)) return response;
  await response.body?.cancel();
  const from = input instanceof Request ? input.url : String(input);
  throw new RedirectedError(from, response.headers.get('location'));
};

/**
 * Asks the server of a Local provider where it runs a model.
 *
 * Do not ask about a name that `isOllamaCloudModel` knows: Ollama passes that question on.
 *
 * Throws when the server cannot be reached, with the network error as the cause, so that a caller
 * treats it like a chat that did not get through.
 */
export async function locateModel(question: ModelQuestion): Promise<ModelLocation> {
  if (question.provider.kind === 'ollama') return locateOllamaModel(question, 'Ollama');

  const { name, baseUrl } = question.provider;
  const base = withoutTrailingSlashes(baseUrl ?? '');
  const kindOfServer = `${name} what kind of server it is`;
  const version = await ask(question, kindOfServer, `${ollamaServer(base)}/api/version`);
  if (typeof parseRecord(version.text)?.version === 'string') {
    return locateOllamaModel(question, name);
  }
  // A server without such a page says so, or shows its usual one. Anything else says nothing.
  if (!version.ok && version.status !== 404 && version.status !== 405) {
    return unknown(`Asked what kind of server it is, it answered with HTTP ${version.status}.`);
  }

  // A proxy can hide that page of an Ollama. The list of models comes the way a chat goes.
  const list = await ask(question, kindOfServer, `${base}/models`);
  const models = list.ok ? listedModels(list.text) : [];
  if (models.length === 0) {
    return unknown(
      'It did not say what kind of server it is: it gave no list of its models, so it could be an Ollama behind a proxy.',
    );
  }
  if (models.some(isListedByOllama)) {
    return unknown(
      'It lists its models the way Ollama does, but it does not answer /api/version, so Team-X cannot ask it.',
    );
  }
  return { at: 'server' };
}

/** Ollama looks the name up here as it does for a chat, and it loads nothing. */
async function locateOllamaModel(question: ModelQuestion, server: string): Promise<ModelLocation> {
  const { provider, model } = question;
  const url = `${ollamaServer(provider.baseUrl)}/api/show`;
  const answer = await ask(question, `${server} where "${model}" runs`, url, { model });
  if (answer.status === 404) return unknown('The Ollama server has no model of that name.');
  if (!answer.ok) return unknown(`The Ollama server answered with HTTP ${answer.status}.`);

  const shown = parseRecord(answer.text);
  if (!shown?.details) return unknown('The Ollama server did not say where it runs that model.');
  const { remote_host: host, remote_model: remoteModel } = shown;
  if (!host && !remoteModel) return { at: 'server' };
  return { at: 'elsewhere', model: textOrNull(remoteModel), host: hostOf(host) };
}

const unknown = (why: string): ModelLocation => ({ at: 'unknown', why });

/** `what` completes "Team-X could not ask ...", for a server that did not answer. */
async function ask(
  { apiKey, signal }: ModelQuestion,
  what: string,
  url: string,
  body?: object,
): Promise<{ ok: boolean; status: number; text: string }> {
  const timeout = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
  try {
    const response = await fetchWithoutRedirects(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    return { ok: response.ok, status: response.status, text: await response.text() };
  } catch (err) {
    if (err instanceof RedirectedError) throw err;
    const said = timeout.aborted
      ? `no answer within ${ANSWER_TIMEOUT_MS / 1000} seconds`
      : redactUrlSecrets(messageOf(err), url, sanitizeEndpointForLog(url));
    throw new Error(`Team-X could not ask ${what}: ${said}.`, { cause: err });
  }
}

interface ListedModel {
  id: string;
  owned_by?: unknown;
}

function listedModels(text: string): ListedModel[] {
  const data = parseRecord(text)?.data;
  if (!Array.isArray(data)) return [];
  return data.filter((entry): entry is ListedModel => typeof entry?.id === 'string');
}

/** In this list Ollama gives a model the owner in its name, or "library" when that has none. */
function isListedByOllama({ id, owned_by: owner }: ListedModel): boolean {
  return owner === (id.split('/').at(-2) ?? 'library');
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const textOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);

/** `ollama.com` for the `https://ollama.com:443` that Ollama reports. */
function hostOf(address: unknown): string | null {
  const text = textOrNull(address);
  return text && URL.canParse(text) ? new URL(text).host : text;
}
