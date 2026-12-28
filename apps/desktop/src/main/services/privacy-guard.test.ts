/**
 * Settings, Privacy at the place where a request leaves the app.
 *
 * The real provider factory and the real adapters run here against a stand-in server on a real
 * port. What counts is what arrives there.
 */

import { type IncomingHttpHeaders, type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { buildProviderTools } from '@team-x/provider-router';
import type { PrivacyTier, ProviderConfig, ProviderKind } from '@team-x/shared-types';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
      const reply = answers[request.path]?.(request) ?? { status: 404, body: { detail: 'No' } };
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
    companiesRepo: { getById: () => null },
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

async function embed(provider: Partial<ProviderConfig>) {
  const adapter = await buildEmbedAdapter({
    ...deps(provider),
    provider: 'p',
    model: MODEL,
    dimension: 3,
  });
  if (!adapter) throw new Error('no adapter');
  return adapter;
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

  it('asks Ollama before every request of a turn, so a model that is swapped is found', async () => {
    let turns = 0;
    answers['/v1/chat/completions'] = () => {
      turns += 1;
      return turns < 3 ? TOOL_CALL : TEXT;
    };
    answers['/api/show'] = () => (turns < 2 ? HERE() : AT_OLLAMA_COM());
    const turn = await chat(ollama(), () => 'read');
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
});

/** The kinds that have no address of their own. */
function at(kind: ProviderKind) {
  return kind === 'custom-openai' ? { baseUrl: 'https://models.example.com/v1' } : {};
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
      expect(got.map(({ headers }) => headers.authorization)).toEqual(
        Array(3).fill('Bearer the-key'),
      );
    });

    it.each([
      ['a page of its own', { body: { error: 'Unexpected endpoint' } }],
      ['HTTP 405', { status: 405 }],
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
      const purpose = path.endsWith('embeddings')
        ? 'In Settings, Retrieval, choose an embedding model'
        : 'Choose a model';
      expect(told(await send(compatible()))).toBe(
        [
          '"my-notes" of My server is a cloud model under another name: gpt-oss:120b at ollama.com.',
          'Settings, Privacy allows Local Only, so this request was not sent.',
          `${purpose} that runs on your own server, or raise the privacy tier.`,
        ].join(' '),
      );
      expect(paths()).toEqual(['/api/version', '/api/show']);
    });

    it.each([
      ['does not know the model', { status: 404 }, 'has no model of that name'],
      ['does not say', { body: { ok: true } }, 'did not say'],
      ['fails', { status: 500 }, 'HTTP 500'],
    ])('sends nothing when an Ollama %s', async (_what, reply, why) => {
      answers['/api/version'] = VERSION;
      answers['/api/show'] = () => reply;
      expect(told(await send(compatible()))).toContain(why);
      expect(work()).toEqual([]);
    });

    it.each([401, 403, 429, 500, 502, 503])(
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
      ['a page', { body: '<html></html>' }],
      ['an empty list', { body: { data: [] } }],
      ['a list without names', { body: { data: [{ object: 'model' }, null] } }],
      ['another shape', { body: { data: 'none' } }],
      ['an error', { status: 500, body: { data: [{ id: 'a' }] } }],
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

    it('sends nothing to a server that is off', async () => {
      const closed = createServer();
      await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
      const { port } = closed.address() as AddressInfo;
      await new Promise((resolve) => closed.close(resolve));
      const error = await send(compatible(`http://127.0.0.1:${port}/v1`));
      expect((error as Error).message).toContain('Team-X could not ask My server');
      expect(work()).toEqual([]);
    }, 20_000);

    it('sends nothing to a server that does not answer in time', async () => {
      const soon = AbortSignal.timeout.bind(AbortSignal);
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => soon(ms === 10_000 ? 20 : ms));
      let release: (() => void) | undefined;
      hold = new Promise((resolve) => {
        release = resolve;
      });
      const error = await send(compatible());
      release?.();
      expect((error as Error).message).toBe(
        'Team-X could not ask My server what kind of server it is: no answer within 10 seconds.',
      );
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
        'If that is your own server too, give the provider its address, or raise the privacy tier.',
      ].join(' '),
    );
  });

  it('names where it leads, and nothing secret in the address', async () => {
    answers['/api/show'] = HERE;
    answers['/v1/chat/completions'] = to(AWAY);
    const { error } = await chat(ollama());
    expect(told(error)).toContain('redirects to https://ollama.com. ');
    expect(told(error)).not.toContain('hidden');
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
    expect(told(error)).toMatch(/^Team-X cannot read the address of My server, so it cannot tell/);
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
