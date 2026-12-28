/**
 * Where a model of a Local provider really runs.
 *
 * Ollama passes a request for one of its cloud models on to ollama.com, and such a model can have
 * any name: `ollama cp` and a Modelfile give it one. Only the server knows what is behind a name.
 * So it is asked before work goes to it. The questions carry the name of the model, the key of the
 * provider when the server wants it, and nothing else.
 */

import { ollamaServer, withoutTrailingSlashes } from '@team-x/provider-router';
import type { ProviderConfig } from '@team-x/shared-types';

import { parseRecord } from '../db/json-columns.js';

import { redactUrlSecrets } from './ollama-models.js';

/** On the server that was asked, somewhere else, not installed at all, or nobody can say. */
export type ModelLocation =
  | { at: 'server' }
  | { at: 'missing' }
  | { at: 'elsewhere'; model: string | null; host: string | null }
  | { at: 'unknown'; why: string };

export interface ModelQuestion {
  provider: Pick<ProviderConfig, 'kind' | 'name' | 'baseUrl'>;
  model: string;
  /** What the provider gets with a chat. */
  apiKey?: string;
  signal?: AbortSignal;
}

/**
 * For all questions of one request together: as long as a chat may wait for its first word. A server
 * that writes one answer at a time keeps both waiting. It is a little less than the 120 seconds of
 * a whole turn (`run-agent.ts`), so that the person reads what to do, and not only that it took
 * too long. A shorter clock of the request itself ends the question too.
 */
const ANSWER_TIMEOUT_MS = 110_000;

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

/** The server cannot answer now. It would say the same to the work, so this is the answer to it. */
export class NotNowError extends Error {
  constructor(readonly answer: Response) {
    super(`The server answered with HTTP ${answer.status}.`);
    this.name = 'NotNowError';
  }
}

/** The server does not know such a page, or not this way of asking. Trying again changes nothing. */
const isNoSuchPage = (status: number) => status === 404 || status === 405 || status === 501;
const isNotNow = (status: number) =>
  status === 408 || status === 429 || (status >= 500 && !isNoSuchPage(status));

/** No answer came. The message says what to do, and the cause what went wrong. */
export class NoAnswerError extends Error {
  constructor(message: string, cause: unknown) {
    super(message, { cause });
    this.name = 'NoAnswerError';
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
 * Throws a `NoAnswerError` when the server cannot be reached, with the network error as the cause,
 * so that the AI SDK repeats it like a chat that did not get through, and a `NotNowError` when the
 * server says that it cannot answer now.
 */
export async function locateModel(question: ModelQuestion): Promise<ModelLocation> {
  const ask = createAsk(question);
  if (question.provider.kind === 'ollama') return locateOllamaModel(question, ask);

  const base = withoutTrailingSlashes(question.provider.baseUrl ?? '');
  const version = await ask(`${ollamaServer(base)}/api/version`);
  if (typeof parseRecord(version.text)?.version === 'string') {
    return locateOllamaModel(question, ask);
  }
  // A server without such a page says so, or shows its usual one. Anything else says nothing.
  if (!version.ok && !isNoSuchPage(version.status)) {
    return unknown(`Asked what kind of server it is, it answered with HTTP ${version.status}.`);
  }

  // A proxy can hide that page of an Ollama. The list of models comes the way a chat goes.
  const list = await ask(`${base}/models`, { isForChats: true });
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

/** `isForChats`: a page of the API that the chat uses, which gets the key with every request. */
type Ask = (url: string, how?: { body?: object; isForChats?: boolean }) => Promise<Answer>;

interface Answer {
  ok: boolean;
  status: number;
  text: string;
}

/** Ollama looks the name up here as it does for a chat, and it loads nothing. */
async function locateOllamaModel(
  { provider, model }: ModelQuestion,
  ask: Ask,
): Promise<ModelLocation> {
  // An empty address means what no address does: the usual one of Ollama.
  const server = ollamaServer(provider.baseUrl || undefined);
  const answer = await ask(`${server}/api/show`, { body: { model } });
  const shown = parseRecord(answer.text);
  // Ollama says so with an error of its own: 404, or 400 for a name that no model can have. A proxy
  // that hides the page has another one.
  const isMissing = (answer.status === 404 || answer.status === 400) && shown?.error;
  if (provider.kind === 'ollama' && isMissing) return { at: 'missing' };
  if (provider.kind !== 'ollama' && isNoSuchPage(answer.status)) {
    return unknown('It answers like an Ollama, but /api/show does not know this model.');
  }
  if (!answer.ok) return unknown(`The Ollama server answered with HTTP ${answer.status}.`);

  if (!shown?.details) return unknown('The Ollama server did not say where it runs that model.');
  const { remote_host: host, remote_model: remoteModel } = shown;
  if (!host && !remoteModel) return { at: 'server' };
  return { at: 'elsewhere', model: textOrNull(remoteModel), host: hostOf(host) };
}

const unknown = (why: string): ModelLocation => ({ at: 'unknown', why });

/** Asks the server of one question, with one clock for all it asks. */
function createAsk({ provider, apiKey, signal }: ModelQuestion): Ask {
  const timeout = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
  const until = signal ? AbortSignal.any([signal, timeout]) : timeout;

  return async (url, { body, isForChats = false } = {}) => {
    const send = (key?: string) =>
      fetchWithoutRedirects(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: until,
      });
    /** Null when the server wants to see a key first: it says so, or it sends us to a login page. */
    const sendWithoutKey = async () => {
      try {
        const response = await send();
        if (response.status !== 401 && response.status !== 403) return response;
        await response.body?.cancel();
        return null;
      } catch (err) {
        if (err instanceof RedirectedError) return null;
        throw err;
      }
    };
    try {
      // The key goes to the address that was asked, and never to where a redirect leads.
      const response =
        isForChats || !apiKey
          ? await send(apiKey)
          : ((await sendWithoutKey()) ?? (await send(apiKey)));
      if (isNotNow(response.status)) throw new NotNowError(response);
      return { ok: response.ok, status: response.status, text: await response.text() };
    } catch (err) {
      if (err instanceof RedirectedError || err instanceof NotNowError) throw err;
      const name = provider.kind === 'ollama' ? 'Ollama' : provider.name;
      // Not the path or the password in an address: they can hold a secret.
      const server = `${name} at ${new URL(url).origin}`;
      throw new NoAnswerError(
        until.aborted
          ? `${server} did not answer in time. Check that it is running and not busy, then try again.`
          : `Could not reach ${server}${whatToDo(err, url)}`,
        err,
      );
    }
  };
}

/** Completes "Could not reach ...", with what a person needs who has to fix it. */
function whatToDo(err: unknown, url: string): string {
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause : err;
  if ((cause as { code?: unknown } | null)?.code === 'ECONNREFUSED') {
    return '. Start it, then try again.';
  }
  const said = redactUrlSecrets(messageOf(cause), url, new URL(url).origin);
  return `: ${said}. Check the address, and that the server is running, then try again.`;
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
