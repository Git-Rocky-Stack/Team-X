/**
 * Settings, Privacy at the place where a request leaves the app.
 *
 * The real provider factory and the real adapters run here against a stand-in server on a real
 * port. What counts is what arrives there.
 */

import {
  type IncomingHttpHeaders,
  type RequestListener,
  type Server,
  createServer,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import { buildProviderTools } from '@team-x/provider-router';
import type { PrivacyTier, ProviderConfig, ProviderKind } from '@team-x/shared-types';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EmployeeRow } from '../db/repos/employees.js';

import { ChosenProviderUnusableError } from './chosen-provider.js';
import { PrivacyTierViolationError } from './privacy-guard.js';
import { buildEmbedAdapter, createProviderFactory } from './provider-factory.js';
import type { ProvidersService } from './providers.js';

const SECRET = 'The merger closes on Friday.';
const MODEL = 'my-notes';

interface Request {
  path: string;
  body: string;
  headers: IncomingHttpHeaders;
}
interface Reply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Ends the connection without an answer. */
  hangUp?: boolean;
}

let server: Server;
let origin: string;
/** Every request the stand-in got. */
let got: Request[];
/** What it answers, by path. It says 404 to every other path. */
let answers: Record<string, (request: Request) => Reply>;
let limit: PrivacyTier;
/** The stand-in answers when this is over. */
let hold: Promise<void>;

/** The requests that carry work, wherever they went. */
const work = () => got.filter(({ body }) => body.includes(SECRET));
const paths = () => got.map(({ path }) => path);

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (part) => {
      body += part;
    });
    req.on('end', async () => {
      const request = { path: req.url ?? '', body, headers: req.headers };
      got.push(request);
      await hold;
      const answer = Object.entries(answers).find(([path]) => path === request.path)?.[1];
      const reply = answer?.(request) ?? { status: 404, body: { detail: 'No' } };
      if (reply.hangUp) return req.socket.destroy();
      res.writeHead(reply.status ?? 200, reply.headers);
      res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const stream = (...choices: object[]): Reply => ({
  headers: { 'content-type': 'text/event-stream' },
  body: `${choices
    .map((choice) => ({
      id: '1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'm',
      ...choice,
    }))
    .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
    .join('')}data: [DONE]\n\n`,
});
const TEXT = stream(
  { choices: [{ index: 0, delta: { role: 'assistant', content: 'Fine.' } }] },
  { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
  { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
);
const call = { id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } };
const TOOL_CALL = stream(
  { choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, ...call }] } }] },
  { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
  { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
);
/** Busy, and glad to be asked again at once. */
const BUSY: Reply = { status: 503, headers: { 'retry-after-ms': '1' } };

const VERSION = () => ({ body: { version: '0.40.13' } });
const HERE = () => ({ body: { details: { family: 'llama' } } });
const NO_SUCH_MODEL = () => ({ status: 404, body: { error: "model 'x' not found" } });
const AT_OLLAMA_COM = () => ({
  body: { details: {}, remote_model: 'gpt-oss:120b', remote_host: 'https://ollama.com:443' },
});
const listOf =
  (...data: object[]) =>
  () => ({ body: { object: 'list', data } });
const LM_STUDIO = listOf({ id: 'qwen/qwen3-8b', object: 'model', owned_by: 'organization_owner' });

const PROVIDER = { id: 'p', name: 'My server', enabled: true, defaultModel: MODEL };

function deps(provider: Partial<ProviderConfig>) {
  const row = { ...PROVIDER, ...provider } as unknown as ProviderConfig;
  return {
    providersService: {
      get: () => row,
      isConfigured: async () => true,
    } as unknown as ProvidersService,
    secretsStore: { getApiKey: async () => 'the-key' },
    companiesRepo: { getById: () => ({ settingsJson: '{"defaultProviderId":"p"}' }) },
    getMaxPrivacyTier: () => limit,
  };
}

const TOOLS = (execute: () => unknown) =>
  buildProviderTools([
    {
      name: 'read_file',
      description: 'Read a file.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => execute(),
    },
  ]);

/** One turn of an employee, and how it ended. */
async function chat(provider: Partial<ProviderConfig>, execute?: () => unknown) {
  const seen = { text: '', results: [] as unknown[], error: null as unknown };
  try {
    const bound = await createProviderFactory(deps(provider)).create({ providerId: 'p' });
    const messages = [{ role: 'user' as const, content: SECRET }];
    const tools = execute ? { tools: TOOLS(execute), maxSteps: 5 } : {};
    for await (const event of bound.stream({ system: '', messages, ...tools })) {
      seen.text += event.delta ?? '';
      if (event.toolResult) seen.results.push(event.toolResult.result);
    }
  } catch (error) {
    seen.error = error;
  }
  return seen;
}

async function embed(provider: Partial<ProviderConfig>, model = MODEL) {
  const adapter = await buildEmbedAdapter({
    ...deps(provider),
    provider: 'p',
    model,
    dimension: 3,
  });
  if (!adapter) throw new Error('no adapter');
  return adapter;
}

/** Why somebody who works for the company, or a helper of the app itself, gets no answer. */
async function replyError(provider: Partial<ProviderConfig>, who: Partial<EmployeeRow>) {
  const employee = { companyId: 'c', providerPref: 'p', modelPref: null, ...who } as EmployeeRow;
  try {
    const { stream } = await createProviderFactory(deps(provider)).resolveForEmployee(employee);
    for await (const _ of stream({ system: '', messages: [{ role: 'user', content: SECRET }] }));
    return null;
  } catch (error) {
    return error;
  }
}

/** A refusal, in the words a person reads. */
const told = (error: unknown) => {
  expect(error).toBeInstanceOf(PrivacyTierViolationError);
  return (error as Error).message;
};

const compatible = (baseUrl = `${origin}/v1`) => ({
  kind: 'custom-openai' as const,
  privacyTier: 'local' as const,
  baseUrl,
});
const ollama = () => ({ kind: 'ollama' as const, privacyTier: 'local' as const, baseUrl: origin });

beforeEach(() => {
  got = [];
  answers = { '/v1/chat/completions': () => TEXT };
  limit = 'local';
  hold = Promise.resolve();
});
afterEach(() => vi.restoreAllMocks());

/**
 * The clock of `ms`, which runs out when the stand-in has got the question `path`. A real one could
 * run out before, and then the question reached the stand-in in the next test.
 */
function clockOf(ms: number) {
  const real = AbortSignal.timeout.bind(AbortSignal);
  const clock = new AbortController();
  const clocks = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((asked) => (asked === ms ? clock.signal : real(asked)));
  const runOut = async (path: string) => {
    await vi.waitFor(() => expect(paths()).toContain(path), { timeout: 4_000, interval: 5 });
    clock.abort(new DOMException('The clock ran out.', 'TimeoutError'));
  };
  return [clocks, runOut] as const;
}

/** Every provider, and the limits that forbid it. */
const LOWERED: Array<[ProviderKind, PrivacyTier, PrivacyTier]> = [
  ['anthropic', 'proprietary-cloud', 'open-source-cloud'],
  ['anthropic', 'proprietary-cloud', 'local'],
  ['openai', 'proprietary-cloud', 'open-source-cloud'],
  ['openai', 'proprietary-cloud', 'local'],
  ['google', 'proprietary-cloud', 'open-source-cloud'],
  ['google', 'proprietary-cloud', 'local'],
  ['openrouter', 'proprietary-cloud', 'open-source-cloud'],
  ['openrouter', 'proprietary-cloud', 'local'],
  ['custom-openai', 'proprietary-cloud', 'open-source-cloud'],
  ['custom-openai', 'proprietary-cloud', 'local'],
  ['custom-openai', 'open-source-cloud', 'local'],
  ['groq', 'open-source-cloud', 'local'],
  ['together', 'open-source-cloud', 'local'],
  ['fireworks', 'open-source-cloud', 'local'],
  ['ollama', 'open-source-cloud', 'local'],
];

/** Brings what is meant for a provider's own address to the stand-in, which then says `reply`. */
function standInForAll(reply: (count: number) => Reply) {
  const real = globalThis.fetch;
  const sent: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    sent.push(String(input));
    answers['/any'] = () => reply(sent.length);
    return real(`${origin}/any`, init);
  });
  return sent;
}

describe('a limit that is lowered while a turn runs', () => {
  it.each(LOWERED)(
    'stops %s in %s when the SDK repeats a request under %s',
    async (kind, privacyTier, lowered) => {
      limit = 'proprietary-cloud';
      const sent = standInForAll(() => {
        limit = lowered;
        return BUSY;
      });
      const { error } = await chat({ kind, privacyTier, baseUrl: undefined, ...at(kind) });
      expect(sent).toHaveLength(1);
      expect(work()).toHaveLength(1);
      // The words of the refusal, without what the SDK says about its attempts.
      expect(told(error)).toMatch(
        /^Provider "My server \(my-notes\)" is .*, but Settings, Privacy/,
      );
    },
  );

  it.each(LOWERED.filter(([kind]) => !['anthropic', 'openai', 'google'].includes(kind)))(
    'sends %s in %s nothing more after a tool under %s, and keeps the result',
    async (kind, privacyTier, lowered) => {
      limit = 'proprietary-cloud';
      const sent = standInForAll((count) => (count === 1 ? TOOL_CALL : TEXT));
      const turn = await chat({ kind, privacyTier, ...at(kind) }, () => {
        limit = lowered;
        return 'what the file says';
      });
      expect(sent).toHaveLength(1);
      expect(turn.results).toEqual(['what the file says']);
      expect(told(turn.error)).toContain('Settings, Privacy allows');
    },
  );

  it.each([
    ['groq', 'open-source-cloud', 'open-source-cloud'],
    ['anthropic', 'proprietary-cloud', 'proprietary-cloud'],
  ] as const)('lets %s in %s go on under %s', async (kind, privacyTier, lowered) => {
    limit = 'proprietary-cloud';
    const sent = standInForAll(() => {
      limit = lowered;
      return { ...BUSY, status: got.length < 3 ? 503 : 400 };
    });
    await chat({ kind, privacyTier });
    expect(sent).toHaveLength(3);
  });

  it('stops the next request to a cloud model of Ollama, and names the model', async () => {
    limit = 'open-source-cloud';
    answers['/v1/chat/completions'] = () => TOOL_CALL;
    answers['/api/show'] = AT_OLLAMA_COM;
    const turn = await chat(ollama(), () => {
      limit = 'local';
      return 'read';
    });
    expect(paths()).toEqual(['/v1/chat/completions', '/api/show']);
    expect(turn.results).toEqual(['read']);
    expect(told(turn.error)).toContain('gpt-oss:120b at ollama.com');
  });

  it.each([
    ['Ollama', () => ollama()],
    ['an OpenAI-compatible server', () => compatible()],
  ])('asks %s before every request of a turn, so a swapped model is found', async (_who, at) => {
    let turns = 0;
    answers['/api/version'] = VERSION;
    answers['/v1/chat/completions'] = () => {
      turns += 1;
      return turns < 3 ? TOOL_CALL : TEXT;
    };
    answers['/api/show'] = () => (turns < 2 ? HERE() : AT_OLLAMA_COM());
    const turn = await chat(at(), () => 'read');
    expect(work()).toHaveLength(2);
    expect(turn.results).toEqual(['read', 'read']);
    expect(told(turn.error)).toContain('gpt-oss:120b at ollama.com');
  });

  it.each([
    ['ollama', 'open-source-cloud'],
    ['openai', 'proprietary-cloud'],
    ['custom-openai', 'open-source-cloud'],
  ] as const)('stops the next embedding of %s in %s', async (kind, privacyTier) => {
    limit = 'proprietary-cloud';
    const vectors = { embeddings: [[1, 0, 0]], data: [{ embedding: [1, 0, 0], index: 0 }] };
    const sent = standInForAll(() => ({ body: vectors }));
    const adapter = await embed({ kind, privacyTier, ...at(kind) });
    await expect(adapter.embed([SECRET])).resolves.toEqual([[1, 0, 0]]);
    limit = 'local';
    told(await adapter.embed([SECRET]).catch((error) => error));
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['switched off', (row: ProviderConfig) => ({ ...row, enabled: false })],
    ['removed', () => null],
    ['kept', (row: ProviderConfig) => row],
  ])(
    'checks again after its server said where the model runs: provider %s',
    async (how, change) => {
      limit = 'local';
      let row: ProviderConfig | null = { ...PROVIDER, ...ollama() } as ProviderConfig;
      // Settings changes while Team-X waits for this answer.
      answers['/api/show'] = () => {
        row = change(row as ProviderConfig);
        return HERE();
      };
      answers['/api/embed'] = () => ({ body: { embeddings: [[1, 0, 0]] } });
      const adapter = await buildEmbedAdapter({
        ...deps({}),
        providersService: { get: () => row },
        provider: 'p',
        model: MODEL,
        dimension: 3,
      });
      const error = await adapter.embed([SECRET]).then(
        () => null,
        (reason) => reason,
      );
      if (how === 'kept') {
        expect(error).toBeNull();
        expect(work()).toHaveLength(1);
      } else {
        expect(error).toBeInstanceOf(ChosenProviderUnusableError);
        expect(work()).toEqual([]);
      }
      expect(paths()[0]).toBe('/api/show');
    },
  );
});

/** The kinds that have no address of their own. */
function at(kind: ProviderKind) {
  return kind === 'custom-openai' ? { baseUrl: 'https://models.example.com/v1' } : {};
}

const LOOKS_LIKE_ONE = 'It answers like an Ollama, but /api/show does not know this model.';

/** What a server answers that can do it later, and the questions it can be asked. */
const LATER = [408, 429, 500, 502, 503, 504].flatMap((status) =>
  ['/api/version', '/api/show', '/v1/models'].map((question) => [status, question] as const),
);

/** The address of a server that is off, and the way to turn it on. */
async function serverThatIsOff() {
  const off = createServer(server.listeners('request')[0] as RequestListener);
  const listen = (port: number) =>
    new Promise<void>((resolve) => off.listen(port, '127.0.0.1', resolve));
  const close = () => new Promise((resolve) => off.close(resolve));
  await listen(0);
  const { port } = off.address() as AddressInfo;
  await close();
  return { origin: `http://127.0.0.1:${port}`, start: () => listen(port), close };
}

/** An employee and the search index send work the same way, so each case below runs for both. */
const SENDERS: Array<[string, string, (provider: Partial<ProviderConfig>) => Promise<unknown>]> = [
  ['a chat', '/v1/chat/completions', async (provider) => (await chat(provider)).error],
  [
    'the search index',
    '/v1/embeddings',
    async (provider) => {
      answers['/v1/embeddings'] ??= () => ({
        body: { data: [{ embedding: [1, 0, 0], index: 0 }] },
      });
      const adapter = await embed(provider);
      return adapter.embed([SECRET]).then(
        () => null,
        (error) => error,
      );
    },
  ],
];

describe.each(SENDERS)(
  'an OpenAI-compatible Local provider under Local Only: %s',
  (_who, path, send) => {
    it('reaches a server that is not an Ollama', async () => {
      answers['/v1/models'] = LM_STUDIO;
      await expect(send(compatible())).resolves.toBeNull();
      expect(paths()).toEqual(['/api/version', '/v1/models', path]);
      // The first page is one that a chat never asks for, so it does not get the key.
      expect(got.map(({ headers }) => headers.authorization)).toEqual([
        undefined,
        'Bearer the-key',
        'Bearer the-key',
      ]);
    });

    it.each([401, 403])('shows the key to a server that wants it, with HTTP %i', async (status) => {
      const locked =
        (reply: () => Reply) =>
        ({ headers }: Request) =>
          headers.authorization === 'Bearer the-key' ? reply() : { status };
      answers['/api/version'] = locked(VERSION);
      answers['/api/show'] = locked(HERE);
      await expect(send(compatible())).resolves.toBeNull();
      expect(paths()).toEqual(['/api/version', '/api/version', '/api/show', '/api/show', path]);
    });

    it.each([302, 307])(
      'shows the key to a server that sends whoever has none to a login page, with HTTP %i',
      async (status) => {
        const locked =
          (reply: () => Reply) =>
          ({ headers }: Request) =>
            headers.authorization === 'Bearer the-key'
              ? reply()
              : { status, headers: { location: '/login' } };
        answers['/api/version'] = locked(VERSION);
        answers['/api/show'] = locked(HERE);
        await expect(send(compatible())).resolves.toBeNull();
        expect(paths()).toEqual(['/api/version', '/api/version', '/api/show', '/api/show', path]);
      },
    );

    it('refuses when it is redirected with the key too, which no other address gets', async () => {
      const real = globalThis.fetch;
      const asked: Array<[string, string | null]> = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        asked.push([String(input), new Headers(init?.headers).get('authorization')]);
        return real(input, init);
      });
      const location = 'https://login.example.com/?next=1';
      answers['/api/version'] = () => ({ status: 302, headers: { location } });
      expect(told(await send(compatible()))).toContain('redirects to https://login.example.com.');
      expect(asked).toEqual([
        [`${origin}/api/version`, null],
        [`${origin}/api/version`, 'Bearer the-key'],
      ]);
    });

    it.each([
      ['a page of its own', { body: { error: 'Unexpected endpoint' } }],
      ['HTTP 405', { status: 405 }],
      ['HTTP 501', { status: 501 }],
    ])('reaches one that answers a strange address with %s', async (_what, reply) => {
      answers['/api/version'] = () => reply;
      answers['/v1/models'] = LM_STUDIO;
      await expect(send(compatible())).resolves.toBeNull();
      expect(paths()).toContain(path);
    });

    it('reaches a model that an Ollama runs itself', async () => {
      answers['/api/version'] = VERSION;
      answers['/api/show'] = HERE;
      await expect(send(compatible())).resolves.toBeNull();
      expect(paths()).toEqual(['/api/version', '/api/show', path]);
      expect(got[1]?.body).toBe(JSON.stringify({ model: MODEL }));
    });

    it('sends nothing to a cloud model that an Ollama has under another name', async () => {
      answers['/api/version'] = VERSION;
      answers['/api/show'] = AT_OLLAMA_COM;
      const [purpose, restart] = path.endsWith('embeddings')
        ? [
            'In Settings, Providers, under Retrieval, choose an embedding model',
            ' and restart Team-X',
          ]
        : ['Choose a model', ''];
      expect(told(await send(compatible()))).toBe(
        [
          '"my-notes" of My server is a cloud model under another name: gpt-oss:120b at ollama.com.',
          'Settings, Privacy allows Local Only, so this request was not sent.',
          `${purpose} that runs on your own server${restart}, or raise the privacy tier.`,
        ].join(' '),
      );
      expect(paths()).toEqual(['/api/version', '/api/show']);
    });

    it.each([
      ['does not know the model', { status: 404 }, LOOKS_LIKE_ONE],
      ['has no such page', { status: 405 }, LOOKS_LIKE_ONE],
      ['does not know such a page', { status: 501 }, LOOKS_LIKE_ONE],
      ['does not say', { body: { ok: true } }, 'did not say'],
      ['wants another key', { status: 401 }, 'HTTP 401'],
    ])('sends nothing when an Ollama %s', async (_what, reply, why) => {
      answers['/api/version'] = VERSION;
      answers['/api/show'] = () => reply;
      expect(told(await send(compatible()))).toContain(why);
      expect(work()).toEqual([]);
    });

    it.each([400, 401, 403])(
      'sends nothing when the question what it is gets HTTP %i',
      async (status) => {
        answers['/api/version'] = () => ({ status });
        answers['/v1/models'] = LM_STUDIO;
        expect(told(await send(compatible()))).toContain(`HTTP ${status}`);
        expect(work()).toEqual([]);
      },
    );

    // A proxy that passes on nothing but /v1 hides the rest of an Ollama. The list of models comes
    // the same way as the chat, and Ollama gives every model the owner that its name has.
    it.each([
      ['my-notes:latest', 'library'],
      ['rocky/my-notes:latest', 'rocky'],
      ['hf.co/bartowski/Llama-3.2-1B-GGUF:Q4_K_M', 'bartowski'],
    ])('sends nothing to an Ollama behind a proxy, which lists %s', async (id, owner) => {
      answers['/v1/models'] = listOf(
        { id: 'other', object: 'model', owned_by: 'someone' },
        { id, object: 'model', owned_by: owner },
      );
      expect(told(await send(compatible()))).toContain('lists its models the way Ollama does');
      expect(work()).toEqual([]);
    });

    it.each([
      ['no list', { status: 404 }],
      ['a page it does not know', { status: 501 }],
      ['a page', { body: '<html></html>' }],
      ['an empty list', { body: { data: [] } }],
      ['a list without names', { body: { data: [{ object: 'model' }, null] } }],
      ['another shape', { body: { data: 'none' } }],
      ['an error', { status: 401, body: { data: [{ id: 'a' }] } }],
    ])('sends nothing to a server that shows nothing of itself: %s', async (_what, reply) => {
      answers['/v1/models'] = () => reply;
      expect(told(await send(compatible()))).toContain('did not say what kind of server it is');
      expect(work()).toEqual([]);
    });

    it('asks below the prefix of a proxy, where the chat goes too', async () => {
      answers['/box/api/version'] = VERSION;
      answers['/box/api/show'] = AT_OLLAMA_COM;
      answers['/api/version'] = () => ({ status: 404 });
      expect(told(await send(compatible(`${origin}/box/v1/`)))).toContain('gpt-oss:120b');
      expect(paths()).toEqual(['/box/api/version', '/box/api/show']);
    });

    it.each(LATER)(
      'gives back HTTP %i, which a server says to %s, and sends nothing',
      async (status, question) => {
        const busy = {
          status,
          headers: { 'retry-after-ms': '1' },
          body: { error: { message: 'Loading model' } },
        };
        if (question === '/api/show') answers['/api/version'] = VERSION;
        answers[question] = () => busy;
        const error = await send(compatible());
        expect(error).not.toBeInstanceOf(PrivacyTierViolationError);
        expect((error as Error).message).toContain('Loading model');
        expect((error as Error).message).not.toMatch(/privacy|Local Only/i);
        expect(paths()).toContain(question);
        expect(work()).toEqual([]);
      },
    );

    it.each([
      ['Ollama', (at: string) => ({ ...ollama(), baseUrl: `${at}/api` })],
      ['My server', (at: string) => compatible(`${at}/v1`)],
    ])(
      'says that %s is off, and what to do',
      async (name, provider) => {
        const off = await serverThatIsOff();
        const error = await send(provider(off.origin));
        expect((error as Error).message).toBe(
          `Could not reach ${name} at ${off.origin}. Start it, then try again.`,
        );
        expect(work()).toEqual([]);
      },
      20_000,
    );

    it('keeps what is secret in the address out of the message', async () => {
      const off = await serverThatIsOff();
      const error = await send(compatible(`${off.origin}/hunter2/v1`));
      expect((error as Error).message).toContain(`at ${off.origin}. Start it`);
      const withPassword = off.origin.replace('://', '://ann:hunter2@');
      const other = await send(compatible(`${withPassword}/hunter3/v1`));
      expect((other as Error).message).toContain(`Could not reach My server at ${off.origin}: `);
      expect((other as Error).message).toContain('includes credentials');
      expect((other as Error).message).not.toMatch(/hunter|\bann\b|\/v1|\/api/);
    }, 20_000);

    it('says why another connection failed', async () => {
      answers['/api/version'] = () => ({ hangUp: true });
      const error = await send(compatible());
      expect((error as Error).message).toBe(
        `Could not reach My server at ${origin}: other side closed. Check the address, and that the server is running, then try again.`,
      );
      expect(work()).toEqual([]);
    }, 20_000);

    it('waits for all questions of a request as long as a chat waits, and then says what to do', async () => {
      const [clocks, runOut] = clockOf(110_000);
      let release: (() => void) | undefined;
      const never = new Promise<void>((resolve) => {
        release = resolve;
      });
      answers['/api/version'] = () => {
        hold = never;
        return { status: 404 };
      };
      const sent = send(compatible());
      await runOut('/v1/models');
      const error = await sent;
      release?.();
      expect((error as Error).message).toBe(
        `My server at ${origin} did not answer in time. Check that it is running and not busy, then try again.`,
      );
      expect(clocks.mock.calls.filter(([ms]) => ms === 110_000)).toHaveLength(1);
      expect(work()).toEqual([]);
    });

    it.each(['open-source-cloud', 'proprietary-cloud'] as const)(
      'asks nothing under %s',
      async (tier) => {
        limit = tier;
        await expect(send(compatible())).resolves.toBeNull();
        expect(paths()).toEqual([path]);
      },
    );
  },
);

describe('a server that cannot answer yet', () => {
  const LOADING = { ...BUSY, body: { error: { message: 'Loading model' } } };
  /** Says once that it cannot answer, and from then on `reply`. */
  const once = (reply: () => Reply) => {
    let asked = 0;
    return () => {
      asked += 1;
      return asked === 1 ? LOADING : reply();
    };
  };

  it.each([
    ['Ollama', '/api/show', () => ollama()],
    ['an Ollama that is OpenAI-compatible', '/api/version', () => compatible()],
    ['an Ollama that is OpenAI-compatible', '/api/show', () => compatible()],
  ])('gets the work of %s once, after %s has an answer', async (_who, question, at) => {
    answers['/api/version'] = VERSION;
    answers['/api/show'] = HERE;
    answers[question] = once(answers[question] as () => Reply);
    const { text, error } = await chat(at());
    expect(error).toBeNull();
    expect(text).toBe('Fine.');
    expect(work()).toHaveLength(1);
  });

  it('gets the work once when it is another server that has loaded its model', async () => {
    let asked = 0;
    answers['/api/version'] = () => {
      asked += 1;
      return asked === 1 ? LOADING : { status: 404 };
    };
    answers['/v1/models'] = LM_STUDIO;
    expect((await chat(compatible())).text).toBe('Fine.');
    expect(work()).toHaveLength(1);
  });

  it.each([
    ['Ollama', '/api/show', () => ollama()],
    ['an OpenAI-compatible server', '/api/version', () => compatible()],
    ['an OpenAI-compatible server', '/api/show', () => compatible()],
  ])('gets nothing when %s then has a cloud model, after %s', async (_who, question, at) => {
    answers['/api/version'] = VERSION;
    answers['/api/show'] = AT_OLLAMA_COM;
    answers[question] = once(answers[question] as () => Reply);
    const { error } = await chat(at());
    expect(told(error)).toContain('gpt-oss:120b at ollama.com');
    expect(work()).toEqual([]);
  });

  it('gets nothing when its list then turns out to be the one of an Ollama', async () => {
    answers['/v1/models'] = once(listOf({ id: 'my-notes', object: 'model', owned_by: 'library' }));
    expect(told((await chat(compatible())).error)).toContain('the way Ollama does');
    expect(work()).toEqual([]);
  });

  it.each([
    ['Ollama', (at: string) => ({ ...ollama(), baseUrl: at })],
    ['an OpenAI-compatible server', (at: string) => compatible(`${at}/v1`)],
  ])(
    'gets the work when %s is started between two tries',
    async (_who, provider) => {
      const late = await serverThatIsOff();
      answers['/api/version'] = VERSION;
      answers['/api/show'] = HERE;
      const real = globalThis.fetch;
      let failed = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        try {
          return await real(input, init);
        } catch (error) {
          failed += 1;
          if (failed === 1) await late.start();
          throw error;
        }
      });
      const { text } = await chat(provider(late.origin));
      await late.close();
      expect(failed).toBe(1);
      expect(text).toBe('Fine.');
      expect(work()).toHaveLength(1);
    },
    20_000,
  );
});

describe('the address that is asked, and the one that gets the work', () => {
  it.each([undefined, '', 'http://127.0.0.1:11434/v1', 'http://box.lan:11434/api/'])(
    'are the same server for an Ollama at %s',
    async (baseUrl) => {
      const real = globalThis.fetch;
      const asked: URL[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url = new URL(String(input));
        asked.push(url);
        return real(`${origin}${url.pathname}`, init);
      });
      answers['/api/show'] = HERE;
      answers['/api/embed'] = () => ({ body: { embeddings: [[1, 0, 0]] } });
      expect((await chat({ ...ollama(), baseUrl })).error).toBeNull();
      await (await embed({ ...ollama(), baseUrl })).embed([SECRET]);
      expect(asked.map(({ pathname }) => pathname)).toEqual([
        '/api/show',
        '/v1/chat/completions',
        '/api/show',
        '/api/embed',
      ]);
      expect(new Set(asked.map((url) => url.origin)).size).toBe(1);
      if (!baseUrl) expect(asked[0]?.origin).toBe('http://localhost:11434');
    },
  );
});

describe.each(['local', 'open-source-cloud', 'proprietary-cloud'] as const)(
  'an OpenAI-compatible provider without an address under %s',
  (tier) => {
    // The adapter of the search index would take the address of OpenAI for it.
    it.each([undefined, ''])('says so and sends nothing when it is %j', async (baseUrl) => {
      limit = tier;
      const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
      const provider = { ...compatible(), baseUrl };
      const { error } = await chat(provider);
      // Said when Team-X starts, so that Search index can show it. Before, only a lookup said it.
      const unindexed = await embed(provider).catch((err) => err);
      expect(fetched).not.toHaveBeenCalled();
      const said =
        'My server has no server address. Add the provider again in Settings, Providers, with its address, and with the tier Local if it is your own server. Then switch it on';
      expect((error as Error).message).toBe(`${said}, and choose it where this one was chosen.`);
      expect(unindexed.message).toBe(`${said}, choose it under Retrieval, and restart Team-X.`);
    });
  },
);

it('says that the search index got no answer when its own time is over first', async () => {
  const [, runOut] = clockOf(32_000);
  let release: (() => void) | undefined;
  hold = new Promise((resolve) => {
    release = resolve;
  });
  const sent = (await embed(ollama())).embed([SECRET]).catch((err) => err);
  await runOut('/api/show');
  const error = await sent;
  release?.();
  expect(error.message).toBe(
    `Ollama at ${origin} did not answer in time. Check that it is running and not busy, then try again.`,
  );
});

it('ends with the reason of the stop when a turn is stopped while the server is asked', async () => {
  const reason = new Error('The run was stopped.');
  const stop = new AbortController();
  answers['/api/version'] = () => {
    stop.abort(reason);
    return {};
  };
  const { stream } = await createProviderFactory(deps(compatible())).create({ providerId: 'p' });
  const messages = [{ role: 'user' as const, content: SECRET }];
  const ask = async () => {
    for await (const _ of stream({ system: '', messages, signal: stop.signal }));
  };
  await expect(ask()).rejects.toBe(reason);
  // The next question would come now, if the first one had not been stopped too.
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(paths()).toEqual(['/api/version']);
});

/** Enhanced AI names the places where its provider and its model were chosen. */
const HELPER = {
  chosenAt: 'as Helper provider in Settings, Providers, under Enhanced AI',
  modelSetting: 'Helper model in Settings, Providers, under Enhanced AI',
};

/**
 * Who sends work, how their screen calls the model, what is left to do for a provider that is added
 * again, and what they are told when it is refused.
 */
const PLACES: Array<
  [string, string, string, (provider: Partial<ProviderConfig>, model: string) => Promise<unknown>]
> = [
  [
    'an employee with a model of their own',
    'model for Iris in Org, under Details',
    'switch it on, and choose it for Iris in Org, under Details',
    (provider, modelPref) => replyError(provider, { name: 'Iris', modelPref }),
  ],
  [
    'an employee on the default model',
    'default model in Settings, Providers',
    'switch it on, and choose it for Iris in Org, under Details',
    (provider, defaultModel) => replyError({ ...provider, defaultModel }, { name: 'Iris' }),
  ],
  [
    'Copilot or the palette',
    'default model in Settings, Providers',
    'switch it on, and choose it as Default provider in Workspace settings',
    (provider, defaultModel) =>
      replyError(
        { ...provider, defaultModel },
        { name: 'System agent', isSystem: true, providerPref: null },
      ),
  ],
  [
    'whoever tests the connection',
    'default model in Settings, Providers',
    'switch it on, and choose it where this one was chosen',
    async (provider, defaultModel) => (await chat({ ...provider, defaultModel })).error,
  ],
  [
    'Enhanced AI with a model of its own',
    'Helper model in Settings, Providers, under Enhanced AI',
    'switch it on, and choose it as Helper provider in Settings, Providers, under Enhanced AI',
    (provider, model) =>
      createProviderFactory(deps(provider))
        .create({ providerId: 'p', model, ...HELPER })
        .then(async ({ stream }) => {
          const messages = [{ role: 'user' as const, content: SECRET }];
          for await (const _ of stream({ system: '', messages }));
        })
        .catch((error) => error),
  ],
  [
    'the search index',
    'embedding model in Settings, Providers, under Retrieval, and restart Team-X',
    'switch it on, choose it under Retrieval, and restart Team-X',
    async (provider, model) =>
      (await embed(provider, model)).embed([SECRET]).catch((error: unknown) => error),
  ],
];

// Whoever raises the limit opens Team-X to the cloud for everybody. So it is no advice where the
// request would fail all the same.
describe.each(PLACES)('what a higher limit cannot help, told to %s', (who, choice, then, ask) => {
  it('names a model that Ollama does not have', async () => {
    answers['/api/show'] = NO_SUCH_MODEL;
    expect(told(await ask(ollama(), 'qwen3:4b'))).toBe(
      `My server has no model named "qwen3:4b", so this request was not sent. Install it in Ollama, or choose another ${choice}.`,
    );
    expect(paths()).toEqual(['/api/show']);
  });

  it('names a model whose name Ollama does not take', async () => {
    answers['/api/show'] = () => ({ status: 400, body: { error: 'invalid model name' } });
    expect(told(await ask(ollama(), 'llama 3.1'))).toBe(
      `My server has no model named "llama 3.1", so this request was not sent. Install it in Ollama, or choose another ${choice}.`,
    );
    expect(paths()).toEqual(['/api/show']);
  });

  // "Add provider" asks for an address only for this type, and an Ollama answers it at /v1. The
  // type starts at another tier, and Team-X does not use it for the search index without a key.
  it.each([
    ['my-notes', compatible, ''],
    ['my-notes-cloud', compatible, ''],
    ['my-notes', ollama, ' For Ollama, any text will do as the API key.'],
  ])('names an address that cannot be read, with the model %s', async (model, provider, key) => {
    expect(told(await ask({ ...provider(), baseUrl: 'box.lan:1234/v1' }, model))).toBe(
      `Team-X cannot read the address of My server, so this request was not sent. Add the provider again in Settings, Providers as OpenAI-compatible, with the tier Local and an address that starts with http:// or https://. Then ${then}.${key}`,
    );
    expect(got).toEqual([]);
  });

  it.each([ollama, compatible])('names a blank name of a model', async (provider) => {
    expect(told(await ask(provider(), '  '))).toBe(
      `The model name for My server is blank, so this request was not sent. Enter the ${choice}.`,
    );
    expect(got).toEqual([]);
  });

  it('still names the limit for a cloud model, and an employee only to who works for you', async () => {
    const said = told(await ask(ollama(), 'gpt-oss:120b-cloud'));
    expect(said).toMatch(/Settings, Privacy allows Local Only, .*, or raise the privacy tier\.$/);
    expect(said.includes('For this employee')).toBe(who.startsWith('an employee'));
  });
});

describe('what a higher limit does help', () => {
  const REDIRECT = () => ({ status: 307, headers: { location: 'https://box.lan/' } });
  it.each<[string, Partial<ProviderConfig>, typeof answers]>([
    ['a provider in the cloud', { kind: 'groq', privacyTier: 'open-source-cloud' }, {}],
    ['a cloud model by its name', { defaultModel: 'gpt-oss:120b-cloud' }, {}],
    ['the address of the cloud', { baseUrl: 'https://ollama.com/v1' }, {}],
    ['a renamed one', {}, { '/api/version': VERSION, '/api/show': AT_OLLAMA_COM }],
    ['a redirect', {}, { '/api/version': REDIRECT }],
    ['a server that only looks like an Ollama', {}, { '/api/version': VERSION }],
    ['a server that answers with an error', {}, { '/api/version': () => ({ status: 400 }) }],
    ['a server without a list of models', {}, {}],
    ['an Ollama whose proxy keeps /api/show to itself', { kind: 'ollama' }, {}],
    [
      'an Ollama whose proxy does not take the question',
      { kind: 'ollama' },
      { '/api/show': () => ({ status: 400, body: { detail: 'No' } }) },
    ],
    [
      'an Ollama behind a proxy',
      {},
      { '/v1/models': listOf({ id: 'a', object: 'model', owned_by: 'library' }) },
    ],
  ])('is named for %s', async (_what, provider, replies) => {
    Object.assign(answers, replies);
    const { error } = await chat({ ...compatible(), ...provider });
    expect(told(error)).toMatch(/ or raise the privacy tier\.$/);
    expect(work()).toEqual([]);
  });

  it('is not named for a provider that every limit refuses', async () => {
    limit = 'proprietary-cloud';
    const provider = { ...compatible(), privacyTier: 'mystery' as PrivacyTier };
    expect(told((await chat(provider)).error)).toBe(
      'Provider "My server (my-notes)" is Unclassified-tier, but Settings, Privacy allows All Providers. Choose a provider with a recognised privacy tier.',
    );
    const adapter = await embed(provider);
    expect(told(await adapter.embed([SECRET]).catch((error) => error))).toMatch(
      / Choose a provider with a recognised privacy tier in Settings, Providers, under Retrieval, and restart Team-X\.$/,
    );
    expect(got).toEqual([]);
  });
});

describe('redirects of a Local provider', () => {
  const to =
    (location: string, status = 307) =>
    () => ({ status, headers: { location } });
  const AWAY = 'https://ollama.com/v1/chat/completions?key=hidden';

  it.each([301, 302, 303, 307, 308])('does not follow a chat that gets HTTP %i', async (status) => {
    answers['/api/show'] = HERE;
    answers['/v1/chat/completions'] = to('/elsewhere', status);
    answers['/elsewhere'] = () => TEXT;
    const { error } = await chat(ollama());
    expect(paths()).toEqual(['/api/show', '/v1/chat/completions']);
    expect(told(error)).toBe(
      [
        `My server redirects to ${origin}.`,
        'Settings, Privacy allows Local Only, so Team-X did not follow.',
        'If that is your own server too, add it in Settings, Providers as OpenAI-compatible, with the tier Local, switch it on, and choose it where this one was chosen, or raise the privacy tier.',
        'For Ollama, any text will do as the API key.',
      ].join(' '),
    );
  });

  it('says how to use the other address for a chat and for the search index', async () => {
    answers['/api/version'] = to('/elsewhere');
    const add =
      'If that is your own server too, add it in Settings, Providers as OpenAI-compatible, with the tier Local';
    expect(told((await chat(compatible())).error)).toMatch(
      new RegExp(
        ` ${add}, switch it on, and choose it where this one was chosen, or raise the privacy tier\\.$`,
      ),
    );
    const adapter = await embed(compatible());
    expect(told(await adapter.embed([SECRET]).catch((err) => err))).toMatch(
      new RegExp(
        ` ${add}, switch it on, choose it under Retrieval, and restart Team-X, or raise the privacy tier\\.$`,
      ),
    );
  });

  it('names where it leads, and nothing secret in the address', async () => {
    answers['/api/show'] = HERE;
    answers['/v1/chat/completions'] = to(AWAY);
    const { error } = await chat(ollama());
    expect(told(error)).toContain('redirects to https://ollama.com. ');
    expect(told(error)).not.toContain('hidden');
  });

  it('asks an Ollama that redirects the question only once, since it has no key', async () => {
    answers['/api/show'] = to('/login', 302);
    expect(told((await chat(ollama())).error)).toContain(`redirects to ${origin}.`);
    expect(paths()).toEqual(['/api/show']);
  });

  it('says so when the server does not say where it leads', async () => {
    answers['/api/show'] = HERE;
    answers['/v1/chat/completions'] = () => ({ status: 307 });
    expect(told((await chat(ollama())).error)).toContain('redirects to another address.');
  });

  it.each([
    ['/api/embed', { '/api/show': HERE }, ollama],
    ['/api/show', {}, ollama],
    ['/api/version', {}, compatible],
    ['/v1/models', {}, compatible],
    ['/api/show', { '/api/version': VERSION }, compatible],
    ['/v1/embeddings', { '/v1/models': LM_STUDIO }, compatible],
  ] as const)('does not follow one of %s for an embedding', async (path, before, provider) => {
    Object.assign(answers, before, { [path]: to('/elsewhere') });
    answers['/elsewhere'] = HERE;
    const adapter = await embed(provider());
    const error = await adapter.embed([SECRET]).catch((err) => err);
    expect(told(error)).toContain(`My server redirects to ${origin}.`);
    expect(paths()).not.toContain('/elsewhere');
    expect(paths().at(-1)).toBe(path);
  });

  it('follows one under another limit', async () => {
    limit = 'open-source-cloud';
    answers['/v1/chat/completions'] = to('/elsewhere');
    answers['/elsewhere'] = () => TEXT;
    await expect(chat(ollama())).resolves.toMatchObject({ text: 'Fine.', error: null });
  });
});

describe('other spellings of ollama.com under Local Only', () => {
  it.each([
    'https:/ollama.com/v1',
    'https:ollama.com/v1',
    'https:///ollama.com/v1',
    'https:\\\\ollama.com/v1',
    'https://ollama%2Ecom/v1',
    'https://ollama\uFF0Ecom/v1',
    'https://ollama\u3002com/v1',
    'https://ollama.com../v1',
    'https://api.ollama.com./v1',
  ])('asks and sends nothing at %s', async (baseUrl) => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    for (const provider of [compatible(baseUrl), { ...ollama(), baseUrl }]) {
      expect(told((await chat(provider)).error)).toContain("the address of Ollama's cloud");
      const adapter = await embed(provider);
      told(await adapter.embed([SECRET]).catch((err) => err));
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it('says that it cannot read an address', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    const { error } = await chat(compatible('ollama.com/v1'));
    expect(told(error)).toMatch(/^Team-X cannot read the address of My server, so this request/);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('lets a server work whose name only ends the same way', async () => {
    const sent = standInForAll((count) =>
      count === 1 ? { status: 404 } : count === 2 ? LM_STUDIO() : TEXT,
    );
    await expect(chat(compatible('https://evilollama.com/v1'))).resolves.toMatchObject({
      text: 'Fine.',
    });
    expect(sent.at(-1)).toBe('https://evilollama.com/v1/chat/completions');
  });
});
