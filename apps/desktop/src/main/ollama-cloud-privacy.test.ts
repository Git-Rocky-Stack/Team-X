/**
 * Local Only, and the models that Ollama runs on its own servers.
 *
 * Every path that reaches a model runs here through the provider routing the app boots, against a
 * stand-in Ollama server on a real port. What counts is what arrives there: Ollama passes a
 * request for a cloud model on to ollama.com, so a request with work in it is a leak.
 */

import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { buildProviderTools } from '@team-x/provider-router';
import {
  type PrivacyTier,
  SYSTEM_AGENT_ROLE_ID,
  SYSTEM_COPILOT_ROLE_ID,
} from '@team-x/shared-types';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AgenticLoopDeps, bootAgenticLoop } from './boot/agentic-loop.js';
import { type CopilotAnalyzerDeps, bootCopilotAnalyzer } from './boot/copilot.js';
import { bootEnhancedAi } from './boot/enhanced-ai.js';
import { bootProviderRouting } from './boot/provider-routing.js';
import { type RagAndContextDeps, bootRagAndContext } from './boot/rag.js';
import { type Repositories, createRepositories } from './boot/repositories.js';
import { runtime } from './boot/runtime-state.js';
import type { TeamXDb } from './db/client.js';
import { HUMAN_USER_ID } from './db/human-user.js';
import { createPendingDelegationsRepo } from './db/repos/pending-delegations.js';
import { createTicketsRepo } from './db/repos/tickets.js';
import { providers as providersTable } from './db/schema.js';
import { type TestDbHandle, makeTestDb } from './db/test-helpers.js';
import type { HandlerContext } from './ipc/handlers/context.js';
import { createProvidersDataHandlers } from './ipc/handlers/providers-data.js';
import type { ResolveTools } from './orchestrator/contracts.js';
import { createEventBus } from './orchestrator/event-bus.js';
import { type ResolveProvider, buildOrchestrator } from './orchestrator/index.js';
import { generateMeetingMinutes } from './orchestrator/meeting-minutes.js';
import { createClassifierCompleteFor } from './services/palette-classifier.js';
import { probeProvider } from './services/provider-probe.js';
import { type ProvidersService, createProvidersService } from './services/providers.js';

vi.mock('electron', () => ({ app: { getPath: () => 'C:/nowhere' } }));

const LOCAL = 'llama3.1:8b';
const CLOUD = 'gpt-oss:120b-cloud';
/** What `ollama cp gpt-oss:120b-cloud my-notes` makes: a cloud model whose name does not say so. */
const RENAMED = 'my-notes';
const SECRET = 'The merger closes on Friday.';

/** What Ollama 0.40.13 answers to /api/show, cut to what matters here. */
const SHOWN: Record<string, object> = {
  [LOCAL]: { details: { family: 'llama' }, model_info: { 'general.architecture': 'llama' } },
  [CLOUD]: { details: {}, remote_model: 'gpt-oss:120b', remote_host: 'https://ollama.com:443' },
  [RENAMED]: { details: {}, remote_model: 'gpt-oss:120b', remote_host: 'https://ollama.com:443' },
};

type ReplyPart = { choices: object[]; usage?: object };
const REPLY: ReplyPart[] = [
  { choices: [{ index: 0, delta: { role: 'assistant', content: '[]' }, finish_reason: null }] },
  { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
  { choices: [], usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 } },
];

let ollama: Server;
let address: string;
/** Every request the stand-in got. */
let got: Array<{ path: string; body: string }>;
/** The parts of the next replies of the model. After these it says REPLY. */
let replies: ReplyPart[][];
/** Set by a test that wants /api/show to answer in its own way. */
let show: ((model: string) => { status: number; body: string; hangsUp?: true }) | null;

/** The requests that carry work: all but the questions about the models themselves. */
const sent = () => got.filter(({ path }) => path !== '/api/show' && path !== '/api/tags');

beforeAll(async () => {
  ollama = createServer((req, res) => {
    let body = '';
    req.on('data', (part) => {
      body += part;
    });
    req.on('end', () => {
      const path = req.url ?? '';
      got.push({ path, body });
      const json = (status: number, value: unknown) =>
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
      if (path === '/api/tags') {
        json(200, { models: Object.keys(SHOWN).map((name) => ({ name, model: name })) });
      } else if (path === '/api/show') {
        const { model } = JSON.parse(body) as { model: string };
        if (show) {
          const answer = show(model);
          if (answer.hangsUp) {
            res.writeHead(answer.status, { 'content-length': '500' });
            res.write(answer.body, () => res.destroy());
            return;
          }
          res.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.body);
        } else if (SHOWN[model]) json(200, SHOWN[model]);
        else json(404, { error: `model '${model}' not found` });
      } else if (path === '/api/embed') {
        const { input } = JSON.parse(body) as { input: string[] };
        json(200, { embeddings: input.map(() => [1, 0, 0]) });
      } else if (path === '/v1/chat/completions') {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        for (const part of replies.shift() ?? REPLY) {
          const chunk = {
            id: '1',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'm',
            ...part,
          };
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }
        res.end('data: [DONE]\n\n');
      } else json(404, {});
    });
  });
  await new Promise<void>((resolve) => ollama.listen(0, '127.0.0.1', resolve));
  address = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}/api`;
});
afterAll(() => new Promise((resolve) => ollama.close(resolve)));

let ctx: TestDbHandle;
let repos: Repositories;
let providers: ProvidersService;
let resolveProvider: ResolveProvider;
let routing: ReturnType<typeof bootProviderRouting>;
let companyId: string;
let iris: string;
let threadId: string;
let messageId: string;
/** The key of every provider in the cloud, if any. */
let cloudKey: string | null;
/** The runtime profile of everybody, if any. */
let profile: { config: Record<string, unknown> } | null;

const setLimit = (tier: PrivacyTier) => repos.settingsRepo.set('max_privacy_tier', tier);

function setProvider(config: { baseUrl?: string; defaultModel?: string }) {
  providers.update('ollama-local', { configJson: JSON.stringify({ baseUrl: address, ...config }) });
}

/** Gives everybody in the company this model. */
function useModel(modelPref: string | null) {
  for (const { id } of repos.employeesRepo.listByCompany(companyId)) {
    repos.employeesRepo.updateProfile({
      employeeId: id,
      providerPref: 'ollama-local',
      modelPref,
    });
  }
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockReturnValue(undefined);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  vi.spyOn(console, 'error').mockReturnValue(undefined);
  got = [];
  replies = [];
  show = null;
  profile = null;
  cloudKey = null;
  ctx = await makeTestDb();
  const db = ctx.db as unknown as TeamXDb;
  repos = createRepositories(db);
  providers = createProvidersService(ctx.db, {
    getApiKey: async () => cloudKey,
  } as unknown as Parameters<typeof createProvidersService>[1]);
  providers.seedIfEmpty();
  setProvider({});
  companyId = repos.companiesRepo.create({ name: 'Alpha', slug: 'alpha' });
  const hire = (roleId: string, name: string, isSystem = false) =>
    repos.employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId,
      roleMdSha: 'sha',
      level: 'officer',
      name,
      title: name,
      isSystem,
    });
  iris = hire('ceo', 'Iris');
  hire(SYSTEM_AGENT_ROLE_ID, 'System agent', true);
  hire(SYSTEM_COPILOT_ROLE_ID, 'Copilot', true);
  threadId = repos.threadsRepo.create({ companyId, kind: 'dm', createdBy: iris });
  messageId = repos.messagesRepo.append({
    threadId,
    authorId: HUMAN_USER_ID,
    authorKind: 'user',
    content: SECRET,
  });
  setLimit('local');
  routing = bootProviderRouting({
    ...repos,
    testMode: false,
    secretsStore: { getApiKey: async () => 'key' },
    providersService: providers,
    runtimeProfilesService: {
      getProfileForEmployee: () =>
        profile && { id: 'p', name: 'Own', kind: 'teamx-internal', enabled: true, ...profile },
    },
    externalRuntimeAdapters: { createResolvedProvider: () => null },
  } as unknown as Parameters<typeof bootProviderRouting>[0]);
  resolveProvider = routing.resolveProvider;
});

afterEach(() => {
  runtime.agenticLoopServiceInstance = null;
  runtime.copilotAnalyzerServiceInstance = null;
  vi.restoreAllMocks();
  ctx.close();
});

const calcCost = () => '0.000000';
const gate = { assertOpen: vi.fn(), isArchived: () => false, close: vi.fn() };
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function orchestrator(resolveTools?: ResolveTools) {
  return buildOrchestrator({
    ...repos,
    bus: createEventBus({ repo: repos.eventsRepo }),
    ticketsRepo: createTicketsRepo(ctx.db),
    calcCost,
    resolveSystemPrompt: async () => 'You are Iris.',
    resolveProvider,
    resolveTools,
    slots: 1,
  });
}

/** What the last failed run of the company says, which is what its page shows. */
const failedRun = () => {
  const everybody = repos.employeesRepo.listByCompany(companyId);
  const runs = everybody.flatMap(({ id }) => repos.runsRepo.listByEmployee(id));
  return runs.find(({ status }) => status === 'error')?.error ?? '';
};

function planner() {
  const service = bootAgenticLoop({
    ...repos,
    ticketsRepo: createTicketsRepo(ctx.db),
    pendingDelegationsRepo: createPendingDelegationsRepo(ctx.db),
    budgetGovernanceService: null,
    modelCallGate: gate,
    bus: createEventBus({ repo: repos.eventsRepo }),
    testMode: false,
    roleLoader: { getSpec: () => null },
    enhancedAiService: null,
    resolveProvider,
  } as unknown as AgenticLoopDeps);
  return async () => {
    const { runId } = await service.start({ companyId, userText: SECRET, employeeId: iris });
    await vi.waitFor(() =>
      expect(repos.runsRepo.getById(runId)?.status ?? 'running').not.toBe('running'),
    );
    return failedRun();
  };
}

/** Enhanced AI with a provider and a model of its own, as Settings, Enhanced AI stores them. */
async function enhancedAi(provider: string, model: string) {
  repos.settingsRepo.set('llm_provider', provider);
  repos.settingsRepo.set('llm_model', model);
  const service = bootEnhancedAi({
    ...repos,
    db: ctx.db as unknown as TeamXDb,
    providersService: providers,
    modelCallGate: gate,
    resolveProvider,
    providerFactory: routing.providerFactory,
    ragService: { retrieve: async () => [] },
  } as unknown as Parameters<typeof bootEnhancedAi>[0]);
  await service?.extractAndStoreFacts(SECRET, { companyId, sourceId: 'thread' });
  return failedRun();
}

/** Each path sends work to a model, and returns what the person is told when that fails. */
const PATHS: Record<string, (model: string) => Promise<string>> = {
  'a chat with an employee': async (model) => {
    useModel(model);
    await orchestrator().enqueueChat({ threadId, employeeId: iris, userMessageId: messageId });
    return '';
  },
  'a ticket or a delegated task': async (model) => {
    useModel(model);
    const turn = { threadId, employeeId: iris, triggerMessageId: messageId };
    await orchestrator().enqueueAgentReply(turn);
    return '';
  },
  'a turn in a meeting': async (model) => {
    useModel(model);
    const turn = { threadId, employeeId: iris, messageId, prompt: SECRET };
    await orchestrator().runMeetingTurn(turn);
    return '';
  },
  'the minutes of a meeting': async (model) => {
    useModel(model);
    const chair = repos.employeesRepo.getById(iris);
    if (!chair) throw new Error('Iris is gone');
    await generateMeetingMinutes(
      { resolveProvider, runsRepo: repos.runsRepo, calcCost, gate },
      {
        companyId,
        threadId,
        chair,
        agenda: SECRET,
        attendees: [],
        transcript: SECRET,
      },
    ).catch((err: unknown) => {
      // A reply that is no protocol is not what this is about.
      if (sent().length === 0) throw err;
    });
    return '';
  },
  'the planner and Copilot chat': (model) => {
    useModel(model);
    return planner()();
  },
  'the insights of Copilot': async (model) => {
    useModel(model);
    repos.settingsRepo.set('copilot_enabled', true);
    const analyzer = bootCopilotAnalyzer({
      ...repos,
      testMode: false,
      bus: createEventBus({ repo: repos.eventsRepo }),
      budgetGovernanceService: null,
      modelCallGate: gate,
      resolveProvider,
      copilotEventWindow: { snapshot: () => [] },
    } as unknown as CopilotAnalyzerDeps);
    const result = await analyzer.tick(companyId, { reason: 'manual' });
    analyzer.stop(companyId);
    return result.errorMessage ?? '';
  },
  'Enhanced AI on the model of the system agent': (model) => {
    useModel(model);
    return enhancedAi('auto', 'auto');
  },
  'Enhanced AI with its own provider and model': (model) => {
    useModel(LOCAL);
    return enhancedAi('ollama-local', model);
  },
  'Enhanced AI with its own model': (model) => {
    useModel(LOCAL);
    return enhancedAi('auto', model);
  },
  'the command palette': async (model) => {
    useModel(model);
    let told = '';
    const completeFor = createClassifierCompleteFor({
      findSystemAgent: (id) => {
        const row = repos.employeesRepo.findSystemByRoleId(id, SYSTEM_AGENT_ROLE_ID);
        return row && repos.employeesRepo.getById(row.id);
      },
      resolveProvider,
      gate,
      logger: {
        warn: (_message, err) => {
          told = messageOf(err);
        },
      },
    });
    await completeFor(companyId)({ system: 'Classify.', user: SECRET });
    return told;
  },
  'the search index': async (model) => {
    const { settingsRepo } = repos;
    settingsRepo.set('rag_enabled', true);
    settingsRepo.set('embedding_provider', 'ollama-local');
    settingsRepo.set('embedding_model', model);
    settingsRepo.set('embedding_dimension', 3);
    const { ragService, ragProblem } = await bootRagAndContext({
      ...repos,
      ticketsRepo: createTicketsRepo(ctx.db),
      testMode: false,
      secretsStore: { getApiKey: async () => null },
      providersService: providers,
      threadDigestService: {},
      runCheckpointService: {},
      artifactService: {},
    } as unknown as RagAndContextDeps);
    if (!ragService) throw new Error(ragProblem() ?? 'no retrieval');
    await ragService.retrieve({ companyId, query: SECRET, topK: 1, threshold: 0 });
    return '';
  },
  'an employee without a model, on the default of the provider': async (model) => {
    useModel(null);
    setProvider({ defaultModel: model });
    await orchestrator().enqueueChat({ threadId, employeeId: iris, userMessageId: messageId });
    return '';
  },
  'an employee without a provider, by the automatic choice': async (model) => {
    setProvider({ defaultModel: model });
    await orchestrator().enqueueChat({ threadId, employeeId: iris, userMessageId: messageId });
    return '';
  },
  'the default provider of the company': async (model) => {
    repos.companiesRepo.update(companyId, { settings: { defaultProviderId: 'ollama-local' } });
    repos.employeesRepo.updateProfile({ employeeId: iris, modelPref: model });
    await orchestrator().enqueueChat({ threadId, employeeId: iris, userMessageId: messageId });
    return '';
  },
  'a runtime profile with a provider and a model': async (model) => {
    useModel(LOCAL);
    profile = { config: { providerId: 'ollama-local', model } };
    await orchestrator().enqueueChat({ threadId, employeeId: iris, userMessageId: messageId });
    return '';
  },
  'a runtime profile with a model': async (model) => {
    useModel(LOCAL);
    profile = { config: { model } };
    await orchestrator().enqueueChat({ threadId, employeeId: iris, userMessageId: messageId });
    return '';
  },
};

const run = (path: string, model: string) => PATHS[path]?.(model).catch(messageOf);

describe.each(Object.keys(PATHS))('Local Only: %s', (path) => {
  it('sends work to a model on this server', async () => {
    await run(path, LOCAL);
    expect(sent().length).toBeGreaterThan(0);
    expect(sent().every(({ body }) => body.includes(`"model":"${LOCAL}"`))).toBe(true);
  });

  it.each([
    ['named as one', CLOUD],
    ['under a local name', RENAMED],
  ])('sends nothing to a cloud model %s, and says why', async (_how, model) => {
    const told = await run(path, model);
    expect(sent()).toEqual([]);
    expect(got.filter(({ body }) => body.includes(SECRET))).toEqual([]);
    expect(told).toContain(`"${model}"`);
    expect(told).toContain('Local Only');
  });

  it('says that Ollama does not have a model, and nothing of the limit', async () => {
    const told = await run(path, 'qwen3:4b');
    expect(sent()).toEqual([]);
    expect(told).toContain('Ollama (Local) has no model named "qwen3:4b", so this request was not');
    expect(told).not.toMatch(/Local Only|privacy|this employee/i);
  });
});

// On a new computer nobody has chosen a model, and Ollama may not have the usual one.
it.each([
  'a chat with an employee',
  'the minutes of a meeting',
  'the planner and Copilot chat',
  'the insights of Copilot',
  'the command palette',
])('says where to choose another default model: %s', async (path) => {
  show = () => ({ status: 404, body: '{"error":"model not found"}' });
  expect(await run(path, '')).toBe(
    `Ollama (Local) has no model named "${LOCAL}", so this request was not sent. Install it in Ollama, or choose another default model in Settings, Providers.`,
  );
  expect(sent()).toEqual([]);
});

const NOBODY_CHOSE = 'an employee without a provider, by the automatic choice';

// It used to send all of these to Anthropic.
describe('Ollama is switched off, and Anthropic is ready', () => {
  let toOthers: string[];
  beforeEach(() => {
    setLimit('proprietary-cloud');
    cloudKey = 'key';
    providers.update('anthropic', { enabled: true });
    providers.update('ollama-local', { enabled: false });
    toOthers = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      toOthers.push(String(input));
      throw new Error('no network in this test');
    });
  });

  it.each(Object.keys(PATHS).filter((path) => path !== NOBODY_CHOSE))(
    'sends nothing to either where Ollama was chosen, and says why: %s',
    async (path) => {
      const told = await run(path, LOCAL);
      expect([...toOthers, ...got]).toEqual([]);
      expect(told).toContain('Ollama (Local) is switched off, so ');
      expect(told).toContain('Switch it on in Settings, Providers, or choose another provider ');
    },
  );

  it('goes to Anthropic where nobody chose', async () => {
    await run(NOBODY_CHOSE, LOCAL);
    expect(toOthers[0]).toContain('https://api.anthropic.com/');
  });
});

it('names whoever writes the minutes, who is not in sight there', async () => {
  expect(await run('the minutes of a meeting', 'qwen3:4b')).toMatch(
    /choose another model for Iris in Org, under Details\.$/,
  );
});

describe('Local Only and a cloud model that another setting replaces', () => {
  beforeEach(() => {
    setLimit('local');
    useModel(CLOUD);
  });

  const expectLocalWork = () => {
    expect(sent().length).toBeGreaterThan(0);
    expect(sent().every(({ body }) => body.includes(`"model":"${LOCAL}"`))).toBe(true);
  };

  it('lets a runtime profile with a model on this server work', async () => {
    profile = { config: { model: LOCAL } };
    await orchestrator().enqueueChat({ threadId, employeeId: iris, userMessageId: messageId });
    expectLocalWork();
  });

  it('lets Enhanced AI with a model on this server work', async () => {
    expect(await enhancedAi('auto', LOCAL)).toBe('');
    expectLocalWork();
  });

  it('lets it work when its employee has a runtime profile with a cloud model', async () => {
    profile = { config: { providerId: 'ollama-local', model: CLOUD } };
    expect(await enhancedAi('auto', LOCAL)).toBe('');
    expectLocalWork();
  });
});

describe('Local Only and the server that Ollama runs on', () => {
  const chat = () => run('a chat with an employee', LOCAL);

  it('asks where the model runs, and tells the server nothing else', async () => {
    await chat();
    expect(got[0]).toEqual({ path: '/api/show', body: JSON.stringify({ model: LOCAL }) });
    expect(sent()).toHaveLength(1);
  });

  it('does not ask about a name that says it, which would go to ollama.com', async () => {
    await run('a chat with an employee', CLOUD);
    expect(got).toEqual([]);
  });

  it.each([
    ['an error that is not one of Ollama', 400, 'Bad Request', 'HTTP 400'],
    ['a page of another program', 200, '<html></html>', 'did not say'],
    ['a reply without the details of a model', 200, '{"ok":true}', 'did not say'],
    ['a list', 200, '[]', 'did not say'],
    ['nothing', 200, 'null', 'did not say'],
  ])('refuses when the server answers with %s', async (_what, status, body, reason) => {
    show = () => ({ status, body });
    const told = await chat();
    expect(sent()).toEqual([]);
    expect(told).toContain(reason);
    expect(told).toContain('Local Only');
  });

  it.each([{ remote_host: 'https://ollama.com:443' }, { remote_model: 'gpt-oss:120b' }])(
    'refuses when the server names only %j',
    async (remote) => {
      show = () => ({ status: 200, body: JSON.stringify({ details: {}, ...remote }) });
      await chat();
      expect(sent()).toEqual([]);
    },
  );

  it('names the model behind another name, and where it runs', async () => {
    const told = await run('a chat with an employee', RENAMED);
    expect(told).toContain('gpt-oss:120b');
    expect(told).toContain('at ollama.com.');
  });

  // `work.failed` is what the chat and the timeline show, word for word.
  it.each([CLOUD, RENAMED])('tells whoever wrote to an employee on %s', async (model) => {
    await run('a chat with an employee', model);
    const shown = repos.eventsRepo
      .listByCompany(companyId, undefined, 20)
      .filter(({ eventType }) => eventType === 'work.failed')
      .map(({ payloadJson }) => JSON.parse(payloadJson).error);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain(`"${model}" of Ollama (Local)`);
    expect(shown[0]).toMatch(
      /so this request was not sent\. For this employee, choose a model that runs/,
    );
  });

  it('refuses the address of Ollama Cloud itself', async () => {
    setProvider({ baseUrl: 'https://ollama.com/api' });
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    const told = await run('a chat with an employee', 'gpt-oss:120b');
    expect(fetched).not.toHaveBeenCalled();
    expect(told).toContain('Local Only');
  });

  it('refuses a blank name', async () => {
    const told = await run('a chat with an employee', '   ');
    expect(got).toEqual([]);
    expect(told).toContain('The model name for Ollama (Local) is blank');
    expect(told).not.toContain('Local Only');
  });

  it('tells a server that is off from a refusal', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const { port } = closed.address() as AddressInfo;
    await new Promise((resolve) => closed.close(resolve));
    setProvider({ baseUrl: `http://127.0.0.1:${port}/api` });
    const told = await run('a chat with an employee', LOCAL);
    expect(told).toBe(
      `Could not reach Ollama at http://127.0.0.1:${port}. Start it, then try again.`,
    );
    expect(told).not.toContain('Local Only');
  });

  it('says why the server was not found, after three tries', async () => {
    const reason = Object.assign(new Error('getaddrinfo ENOTFOUND box.lan'), { code: 'ENOTFOUND' });
    const tries = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new TypeError('fetch failed', { cause: reason }));
    setProvider({ baseUrl: 'http://box.lan:11434/api' });
    const told = await run('a chat with an employee', LOCAL);
    expect(told).toBe(
      'Could not reach Ollama at http://box.lan:11434: getaddrinfo ENOTFOUND box.lan. Check the address, and that the server is running, then try again.',
    );
    expect(tries).toHaveBeenCalledTimes(3);
  }, 20_000);

  it('names the server that hangs up in the middle of its answer', async () => {
    show = () => ({ status: 200, body: '{"details":', hangsUp: true });
    const told = await chat();
    expect(told).toBe(
      `Could not reach Ollama at ${new URL(address).origin}: other side closed. Check the address, and that the server is running, then try again.`,
    );
    expect(sent()).toEqual([]);
    expect(got).toHaveLength(3);
  }, 20_000);

  it('shows the error of a server that cannot answer now, and no way around the limit', async () => {
    show = () => ({ status: 500, body: '{"error":{"message":"The disk is full."}}' });
    const told = await chat();
    expect(sent()).toEqual([]);
    expect(told).toContain('The disk is full.');
    expect(told).not.toMatch(/Local Only|privacy/i);
  });

  it('looks at the limit and the model again when the call goes out', async () => {
    setLimit('proprietary-cloud');
    useModel(CLOUD);
    const row = repos.employeesRepo.getById(iris);
    if (!row) throw new Error('Iris is gone');
    const { stream } = await resolveProvider(row);
    setLimit('local');
    const ask = async () => {
      for await (const _ of stream({ system: '', messages: [{ role: 'user', content: SECRET }] }));
    };
    await expect(ask()).rejects.toThrow('Local Only');
    expect(got).toEqual([]);
  });

  it('stops asking when the turn is stopped', async () => {
    useModel(LOCAL);
    const row = repos.employeesRepo.getById(iris);
    if (!row) throw new Error('Iris is gone');
    const { stream } = await resolveProvider(row);
    const reason = new Error('stopped');
    const ask = async () => {
      const messages = [{ role: 'user' as const, content: SECRET }];
      for await (const _ of stream({ system: '', messages, signal: AbortSignal.abort(reason) }));
    };
    await expect(ask()).rejects.toBe(reason);
    expect(got).toEqual([]);
  });
});

describe('a turn that is under way when Local Only is chosen', () => {
  const says = (toolName: string, text = ''): ReplyPart[] => {
    const call = { id: toolName, type: 'function', function: { name: toolName, arguments: '{}' } };
    const delta = { role: 'assistant', content: text, tool_calls: [{ index: 0, ...call }] };
    return [
      { choices: [{ index: 0, delta, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 } },
    ];
  };

  it('stops before the next request, and says why and which tools have run', async () => {
    setLimit('open-source-cloud');
    useModel(RENAMED);
    replies = [says('read_file', 'Let me look.'), says('create_document'), says('read_file')];
    const run = (toolName: string, last = false) => ({
      name: toolName,
      description: toolName,
      inputSchema: { type: 'object', properties: {} },
      execute: async () => {
        if (last) setLimit('local');
        return { success: true };
      },
    });
    const tools = buildProviderTools([run('read_file'), run('create_document', true)]);
    await expect(
      orchestrator(async () => ({ tools, maxSteps: 5 })).enqueueChat({
        threadId,
        employeeId: iris,
        userMessageId: messageId,
      }),
    ).rejects.toThrow('Local Only');

    expect(sent()).toHaveLength(2);
    const said = [
      `"${RENAMED}" of Ollama (Local) is a cloud model under another name: gpt-oss:120b at ollama.com.`,
      'Settings, Privacy allows Local Only, so this request was not sent.',
      'For this employee, choose a model that runs on your own server, or raise the privacy tier.',
      'Before that, this turn had used these tools, and what they did stays: read file, create document.',
    ].join(' ');
    expect(failedRun()).toBe(said);
    const [shown] = repos.eventsRepo
      .listByCompany(companyId, undefined, 20)
      .filter(({ eventType }) => eventType === 'work.failed');
    expect(JSON.parse(shown?.payloadJson ?? '{}').error).toBe(said);
    const reply = repos.messagesRepo.listByThread(threadId).at(-1);
    expect(reply?.content).toBe('Let me look.');
  });
});

describe('Local Only, and what an employee gets besides the message', () => {
  const SKILL = 'Always name the buyer, Northwind.';
  const FILE = 'The price is 40 million.';

  const bootContext = () =>
    bootRagAndContext({
      ...repos,
      ticketsRepo: createTicketsRepo(ctx.db),
      testMode: false,
      secretsStore: { getApiKey: async () => null },
      providersService: providers,
      threadDigestService: { getLatest: () => null },
      runCheckpointService: { getLatest: () => null },
      artifactService: { list: () => [] },
      vaultService: { retrieve: async () => undefined },
    } as unknown as RagAndContextDeps);

  /** Iris answers on a ticket with a file, and has a Skill. Both go into the system prompt. */
  async function workOnTicket(resolveTools?: ResolveTools) {
    const ticketsRepo = createTicketsRepo(ctx.db);
    const reporter = { reporterId: HUMAN_USER_ID, reporterKind: 'user' } as const;
    const ticketId = ticketsRepo.create({
      companyId,
      title: 'The deal',
      description: '',
      priority: 'medium',
      ...reporter,
    });
    const about = repos.threadsRepo.create({
      companyId,
      kind: 'ticket',
      createdBy: iris,
      ticketId,
    });
    ticketsRepo.setThreadId(ticketId, about);
    const fileId = repos.vaultRepo.create({
      companyId,
      filename: 'deal.md',
      originalName: 'deal.md',
      mimeType: 'text/markdown',
      sizeBytes: FILE.length,
      sha256: 'sha',
      vaultPath: 'deal.md',
      extractedText: FILE,
      uploadedBy: HUMAN_USER_ID,
    });
    repos.ticketAttachmentsRepo.attach(ticketId, fileId, HUMAN_USER_ID);
    const triggerMessageId = repos.messagesRepo.append({
      threadId: about,
      authorId: HUMAN_USER_ID,
      authorKind: 'user',
      content: SECRET,
    });
    const { contextAssemblerService, contextPackerService } = await bootContext();
    await buildOrchestrator({
      ...repos,
      bus: createEventBus({ repo: repos.eventsRepo }),
      ticketsRepo,
      calcCost,
      // As `boot/orchestrator.ts` puts it together.
      resolveSystemPrompt: async () => `You are Iris.\n\n## Installed Skills\n\n${SKILL}`,
      resolveProvider,
      resolveTools,
      contextAssemblerService,
      contextPackerService,
      slots: 1,
    }).enqueueAgentReply({ threadId: about, employeeId: iris, triggerMessageId });
  }

  it('sends the text of a Skill and of an attached file to a model on this server', async () => {
    useModel(LOCAL);
    await workOnTicket();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]?.body).toContain(SKILL);
    expect(sent()[0]?.body).toContain(FILE);
  });

  it.each([CLOUD, RENAMED])('sends neither to %s', async (model) => {
    useModel(model);
    await expect(workOnTicket()).rejects.toThrow('Local Only');
    expect(sent()).toEqual([]);
    expect(got.filter(({ body }) => body.includes(SKILL) || body.includes(FILE))).toEqual([]);
  });

  it('sends neither a second time when Local Only is chosen in between', async () => {
    setLimit('open-source-cloud');
    useModel(RENAMED);
    const call = { id: '1', type: 'function', function: { name: 'look', arguments: '{}' } };
    const delta = { role: 'assistant', tool_calls: [{ index: 0, ...call }] };
    replies = [
      [
        { choices: [{ index: 0, delta, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
      ],
    ];
    const look = {
      name: 'look',
      description: 'look',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => {
        setLimit('local');
        return { success: true };
      },
    };
    const tools = buildProviderTools([look]);
    await expect(workOnTicket(async () => ({ tools, maxSteps: 3 }))).rejects.toThrow('Local Only');
    expect(sent()).toHaveLength(1);
  });

  it.each([true, false])(
    'clears the index of what is gone and asks nobody for it, with Retrieval %s',
    async (isOn) => {
      repos.settingsRepo.set('rag_enabled', isOn);
      repos.settingsRepo.set('embedding_provider', 'ollama-local');
      repos.settingsRepo.set('embedding_model', RENAMED);
      repos.settingsRepo.set('embedding_dimension', 3);
      repos.embeddingsRepo.upsert({
        id: 'passage',
        companyId,
        sourceType: 'vault_file',
        sourceId: 'gone',
        chunkIndex: 0,
        contentText: FILE,
        embedding: Buffer.alloc(12),
        createdAt: 1,
      });
      await bootContext();
      expect(repos.embeddingsRepo.getById('passage')).toBeNull();
      expect(got).toEqual([]);
    },
  );
});

describe('the other limits', () => {
  it.each(['open-source-cloud', 'proprietary-cloud'] as const)(
    '%s lets a cloud model run, and asks the server nothing first',
    async (tier) => {
      setLimit(tier);
      await run('a chat with an employee', CLOUD);
      await run('the search index', RENAMED);
      expect(got.map(({ path }) => path)).toEqual(['/v1/chat/completions', '/api/embed']);
    },
  );
});

describe('a provider in the cloud that somebody added as Local', () => {
  const save = (kind: string, config: object) =>
    ctx.db
      .insert(providersTable)
      .values({
        id: 'mine',
        name: 'Mine',
        kind,
        configJson: JSON.stringify(config),
        privacyTier: 'local',
        enabled: true,
      })
      .run();
  const chat = () => {
    repos.employeesRepo.updateProfile({
      employeeId: iris,
      providerPref: 'mine',
      modelPref: 'gpt-5',
    });
    const turn = { threadId, employeeId: iris, userMessageId: messageId };
    return orchestrator().enqueueChat(turn).catch(messageOf);
  };

  it('gets nothing under Local Only', async () => {
    save('openai', {});
    cloudKey = 'key';
    const elsewhere = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    await expect(chat()).resolves.toContain(
      'Provider "Mine (gpt-5)" is Proprietary Cloud-tier, but ',
    );
    expect(elsewhere).not.toHaveBeenCalled();
  });

  // The guide says so: Team-X takes the word of the person for these.
  it('gets the work when it is OpenAI-compatible', async () => {
    const base = address.replace('/api', '/v1');
    save('custom-openai', { baseUrl: base });
    const send = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
      String(input) === `${base}/models`
        ? Response.json({ object: 'list', data: [{ id: 'gpt-5' }] })
        : send(input, init),
    );
    await chat();
    expect(sent().map(({ path }) => path)).toContain('/v1/chat/completions');
  });
});

describe('Test connection', () => {
  const testConnection = (id: string) =>
    createProvidersDataHandlers({
      providersService: providers,
      probeProvider: (providerId: string) => {
        if (!routing.providerFactory) throw new Error('no factory');
        return probeProvider(routing.providerFactory, providerId);
      },
    } as unknown as HandlerContext).providersTestConnection({ providerId: id });

  it('sends Ollama no prompt, whatever its default model is', async () => {
    setProvider({ defaultModel: CLOUD });
    await expect(testConnection('ollama-local')).resolves.toMatchObject({ ok: true });
    expect(got.map(({ path }) => path)).toEqual(['/api/tags']);
  });

  it('sends nothing to a cloud model through an OpenAI-compatible Local provider', async () => {
    const { id } = providers.add({
      name: 'My server',
      kind: 'custom-openai',
      privacyTier: 'local',
      configJson: JSON.stringify({
        baseUrl: address.replace('/api', '/v1'),
        defaultModel: CLOUD,
      }),
    });
    providers.update(id, { enabled: true });
    vi.spyOn(providers, 'isConfigured').mockResolvedValue(true);
    await expect(testConnection(id)).resolves.toEqual({
      ok: false,
      error: expect.stringContaining('Local Only'),
    });
    expect(got).toEqual([]);
  });
});
