/** What start-up wires for Retrieval and for the context of a turn. */
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PrivacyTier, ProviderConfig, RagStatsResponse } from '@team-x/shared-types';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TeamXDb } from '../db/client.js';
import { createRunsRepo } from '../db/repos/runs.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { type HandlerContext, createHandlerContext } from '../ipc/handlers/context.js';
import type { IpcHandlerDeps } from '../ipc/handlers/deps.js';
import { createPlanningHandlers } from '../ipc/handlers/planning.js';
import { createProvidersDataHandlers } from '../ipc/handlers/providers-data.js';
import { createEventBus } from '../orchestrator/event-bus.js';
import { buildOrchestrator } from '../orchestrator/index.js';
import { createVaultService } from '../services/vault.js';

import { type EnhancedAiDeps, bootEnhancedAi } from './enhanced-ai.js';
import {
  type RagAndContextDeps,
  type RagIpcDeps,
  bootRagAndContext,
  registerRagIpcHandlers,
  startRagIndexer,
} from './rag.js';
import { type Repositories, createRepositories } from './repositories.js';
import { runtime } from './runtime-state.js';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock('electron', () => ({
  app: { getPath: () => 'C:/nowhere' },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
      handlers.set(channel, handler),
  },
}));

// The real one. A test can look into the moment before a file is gone from the disk.
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return { ...real, unlink: vi.fn(real.unlink) };
});

let ctx: TestDbHandle;
let root: string;
let repos: Repositories;
let ticketsRepo: ReturnType<typeof createTicketsRepo>;
let bus: ReturnType<typeof createEventBus>;
let vaultService: ReturnType<typeof createVaultService>;
let companyId: string;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockReturnValue(undefined);
  ctx = await makeTestDb();
  root = await mkdtemp(join(tmpdir(), 'boot-rag-'));
  repos = createRepositories(ctx.db as unknown as TeamXDb);
  ticketsRepo = createTicketsRepo(ctx.db);
  bus = createEventBus({ repo: repos.eventsRepo });
  vaultService = createVaultService({
    vaultRepo: repos.vaultRepo,
    companiesBasePath: join(root, 'companies'),
    getCompanySlug: (id) => repos.companiesRepo.getById(id)?.slug ?? null,
    bus,
  });
  companyId = repos.companiesRepo.create({ name: 'Acme', slug: 'acme' });
});
afterEach(async () => {
  runtime.ragIndexerInstance?.stop();
  runtime.ragIndexerInstance = null;
  vi.unstubAllEnvs();
  ctx.close();
  await rm(root, { recursive: true, force: true });
});

/**
 * Boots as the app does. The settings of a new install leave Retrieval without a provider;
 * 'on' gives it the stand-in for an embedding model that the end-to-end tests use.
 */
async function boot(retrieval: 'on' | 'off' = 'off') {
  vi.stubEnv('TEAM_X_RAG_TEST', retrieval === 'on' ? '1' : '');
  const context = await bootRagAndContext({
    ...repos,
    ticketsRepo,
    vaultService,
    testMode: retrieval === 'on',
    threadDigestService: { getLatest: () => null },
    runCheckpointService: { getLatest: () => null },
  } as unknown as RagAndContextDeps);
  startRagIndexer({
    ...repos,
    ...context,
    ticketsRepo,
    bus,
    db: ctx.db as unknown as TeamXDb,
  });
  return context;
}

it('says in Settings which embedding provider cannot be used, and why', async () => {
  const logged = vi.spyOn(console, 'warn').mockReturnValue(undefined);
  repos.settingsRepo.set('rag_enabled', true);
  repos.settingsRepo.set('embedding_provider', 'openai');
  repos.settingsRepo.set('embedding_model', 'text-embedding-3-small');
  const context = await bootRagAndContext({
    ...repos,
    ticketsRepo,
    vaultService,
    testMode: false,
    providersService: { get: () => ({ id: 'openai', name: 'OpenAI', enabled: false }) },
  } as unknown as RagAndContextDeps);
  // Without the service nothing is indexed, looked up, or remembered of a conversation.
  expect(context.ragService).toBeNull();

  registerRagIpcHandlers({ ...repos, ...context, ticketsRepo } as unknown as RagIpcDeps);
  const ask = (channel: string) => handlers.get(channel)?.({}, companyId);
  const problem =
    'OpenAI is switched off, so nothing is looked up. Switch it on in Settings, Providers, or choose another provider as Embedding provider in Settings, Providers, under Retrieval. Then restart Team-X, and press Rebuild to add what is missing.';
  expect(await ask('rag.stats')).toMatchObject({ enabled: false, problem });
  await expect(ask('rag.rebuildAll')).rejects.toThrow(problem);
  expect(logged.mock.calls).toEqual([[`[rag] ${problem}`]]);
});

describe('what Search index says of a provider that is on', () => {
  let limit: PrivacyTier;
  let key: string | null;
  const fetched = vi.fn();

  beforeEach(() => {
    limit = 'local';
    key = 'key';
    fetched.mockReset().mockRejectedValue(new Error('no network'));
    vi.stubGlobal('fetch', fetched);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function start(
    provider: Partial<ProviderConfig> | (() => Partial<ProviderConfig> | null),
    model: string,
  ) {
    const read = typeof provider === 'function' ? provider : () => provider;
    repos.settingsRepo.set('rag_enabled', true);
    repos.settingsRepo.set('embedding_provider', 'p');
    repos.settingsRepo.set('embedding_model', model);
    const context = await bootRagAndContext({
      ...repos,
      ticketsRepo,
      vaultService,
      testMode: false,
      providersService: {
        get: () => {
          const saved = read();
          return saved && { id: 'p', enabled: true, ...saved };
        },
      },
      secretsStore: { getApiKey: async () => key },
      getMaxPrivacyTier: () => limit,
      threadDigestService: { getLatest: () => null },
      runCheckpointService: { getLatest: () => null },
    } as unknown as RagAndContextDeps);
    registerRagIpcHandlers({ ...repos, ...context, ticketsRepo } as unknown as RagIpcDeps);
    return context;
  }
  const ask = (channel: string) => handlers.get(channel)?.({}, companyId);
  const problem = async () => ((await ask('rag.stats')) as RagStatsResponse).problem;

  it('names a server that has no address, also when it has no key', async () => {
    key = null;
    const logged = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const office = { kind: 'custom-openai', name: 'Office server', privacyTier: 'local' } as const;
    const { ragService } = await start({ ...office, baseUrl: '' }, 'embedder');
    const said =
      'Office server has no server address. Add the provider again in Settings, Providers, with its address, and with the tier Local if it is your own server. Then switch it on, choose it under Retrieval, and restart Team-X.';
    expect(ragService).toBeNull();
    expect(await problem()).toBe(said);
    await expect(ask('rag.rebuildAll')).rejects.toThrow(said);
    expect(logged.mock.calls).toEqual([[`[rag] ${said}`]]);
  });

  it('says that the privacy limit is in the way, for as long as it is', async () => {
    const openai = { kind: 'openai', name: 'OpenAI', privacyTier: 'proprietary-cloud' } as const;
    await start(openai, 'text-embedding-3-small');
    const said =
      'Embedding provider "OpenAI (text-embedding-3-small)" is Proprietary Cloud-tier, but Settings, Privacy allows Local Only. Choose a local provider (Ollama) in Settings, Providers, under Retrieval, and restart Team-X, or raise the privacy tier.';
    expect(await problem()).toBe(said);
    await expect(ask('rag.rebuildAll')).rejects.toThrow(said);

    limit = 'proprietary-cloud';
    expect(await problem()).toBeNull();
    limit = 'open-source-cloud';
    expect(await problem()).toContain('allows Open-Source Cloud');
    expect(fetched).not.toHaveBeenCalled();
  });

  it('says it of a cloud model on an Ollama too, and asks nobody for that', async () => {
    const ollama = { kind: 'ollama', name: 'Ollama', privacyTier: 'local' } as const;
    await start(ollama, 'embedder:cloud');
    expect(await problem()).toContain('"embedder:cloud" of Ollama counts as a cloud model');
    await start(ollama, 'nomic-embed-text');
    expect(await problem()).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  describe('while Team-X runs', () => {
    const OLLAMA = {
      kind: 'ollama',
      name: 'Ollama',
      privacyTier: 'local',
      baseUrl: 'http://box/api',
    };
    const OFF =
      'Ollama is switched off, so nothing is looked up by meaning. Switch it on in Settings, Providers, or choose another provider as Embedding provider in Settings, Providers, under Retrieval. After you choose another one, restart Team-X. Either way, then press Rebuild to add what was written in between.';
    let saved: Partial<ProviderConfig> | null;
    const embedded = () =>
      fetched.mock.calls.filter(([url]) => String(url).endsWith('/embed')).length;

    async function startOn(provider: object) {
      saved = provider as Partial<ProviderConfig>;
      fetched.mockImplementation(async (url: unknown) => {
        if (String(url).endsWith('/embed')) return Response.json({ embeddings: [[1, 0, 0]] });
        return Response.json({ details: { family: 'nomic-bert' } });
      });
      repos.settingsRepo.set('embedding_dimension', 3);
      return start(() => saved && { ...saved }, 'nomic-embed-text');
    }

    it('gets no text while it is switched off, and none after it is removed', async () => {
      const { ragService } = await startOn(OLLAMA);
      const lookUp = () => ragService?.retrieve({ companyId, query: 'q', topK: 1, threshold: 0 });
      await lookUp();
      expect(embedded()).toBe(1);

      saved = { ...OLLAMA, enabled: false } as Partial<ProviderConfig>;
      await expect(lookUp()).rejects.toThrow(OFF);
      expect(await problem()).toBe(OFF);
      await expect(ask('rag.rebuildAll')).rejects.toThrow(OFF);

      saved = OLLAMA as Partial<ProviderConfig>;
      expect(await problem()).toBeNull();
      await lookUp();
      expect(embedded()).toBe(2);

      saved = null;
      await expect(lookUp()).rejects.toThrow('The provider "p" is not in Settings, Providers');
      expect(embedded()).toBe(2);
    });

    it('leaves out what is written while it is off, until Rebuild is pressed', async () => {
      vi.spyOn(console, 'warn').mockReturnValue(undefined);
      const context = await startOn(OLLAMA);
      const db = ctx.db as unknown as TeamXDb;
      startRagIndexer({ ...repos, ...context, ticketsRepo, bus, db });
      const titles = () =>
        repos.embeddingsRepo
          .listByCompany(companyId)
          .map(({ sourceId }) => ticketsRepo.getById(sourceId)?.title)
          .sort();
      async function write(title: string) {
        const ticketId = ticketsRepo.create({
          companyId,
          title,
          description: '',
          priority: 'medium',
          reporterId: 'user',
          reporterKind: 'user',
        });
        bus.emit({
          type: 'ticket.created',
          companyId,
          actorId: 'user',
          actorKind: 'user',
          payload: { ticketId },
        });
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      await write('before');
      saved = { ...OLLAMA, enabled: false } as Partial<ProviderConfig>;
      await write('meanwhile');
      saved = OLLAMA as Partial<ProviderConfig>;
      await write('since');
      expect(await problem()).toBeNull();
      expect(titles()).toEqual(['before', 'since']);

      await ask('rag.rebuildAll');
      expect(titles()).toEqual(['before', 'meanwhile', 'since']);
    });

    describe('with a file that can hold passwords', () => {
      const PASSWORD = 'hunter2';
      const sent = () => fetched.mock.calls.map(([, init]) => String(init?.body)).join('\n');
      const passagesOf = (fileId: string) =>
        repos.embeddingsRepo.listBySource(fileId).map(({ contentText }) => contentText);

      async function startIndexing() {
        const context = await startOn(OLLAMA);
        const db = ctx.db as unknown as TeamXDb;
        startRagIndexer({ ...repos, ...context, ticketsRepo, bus, db });
        return context;
      }

      it.each([
        'production.env',
        'PRODUCTION.ENV',
        '.env.local.txt',
        'app.env.json',
        'credentials.json',
        'secrets.yaml',
      ])('sends nothing of %s when it is added, and nothing at Rebuild', async (name) => {
        await startIndexing();
        const fileId = await upload(name, `TOKEN=${PASSWORD}`);
        const other = await upload('notes.md', 'The blue one.');
        await vi.waitFor(() => expect(passagesOf(other)).toHaveLength(1));
        await ask('rag.rebuildAll');

        expect(sent()).toContain('The blue one.');
        expect(sent()).not.toContain(PASSWORD);
        expect(passagesOf(fileId)).toEqual([]);
        expect(repos.vaultRepo.getById(fileId)?.extractedText).toBeNull();
      });

      /** How its text can be in the index all the same. An old backup brings the first one back. */
      const inTheIndex = {
        'v3.7.0 indexed it': async ({ ragService }: Awaited<ReturnType<typeof startIndexing>>) => {
          const fileId = await upload('production.env', '');
          const extractedText = `TOKEN=${PASSWORD}`;
          repos.vaultRepo.update(fileId, { extractedText });
          const source = { companyId, sourceType: 'vault_file', sourceId: fileId } as const;
          await ragService?.indexSource({ ...source, content: `Vault file\n${extractedText}` });
          return fileId;
        },
        'it got its name later': async () => {
          const fileId = await upload('notes.txt', `TOKEN=${PASSWORD}`);
          await vi.waitFor(() => expect(passagesOf(fileId)).toHaveLength(1));
          vaultService.update(fileId, { originalName: 'production.env' });
          return fileId;
        },
      };

      it.each(Object.entries(inTheIndex))(
        'gives a model its name alone when %s, and Rebuild takes the text out',
        async (_, index) => {
          const context = await startIndexing();
          const fileId = await index(context);
          expect(passagesOf(fileId).join()).toContain(PASSWORD);

          async function read(content: string) {
            const threadId = repos.threadsRepo.create({
              companyId,
              kind: 'dm',
              createdBy: 'user',
            });
            repos.messagesRepo.append({ threadId, authorId: 'rocky', authorKind: 'user', content });
            const { contextAssemblerService } = context;
            const input = { companyId, threadId };
            const { blocks } = await contextAssemblerService.assembleThreadContext(input);
            return blocks.map(({ body }) => body).join('\n');
          }
          const byName = await read('production.env');
          expect(byName).toContain('Name: production.env');
          expect(byName).not.toContain(PASSWORD);
          // To the stand-in every text means the same, so this finds all that is in the index.
          expect(await read('Which one do we use?')).not.toContain(PASSWORD);

          // The Copilot searches the index by itself.
          const enhancedAi = bootEnhancedAi({
            ...repos,
            ...context,
            db: ctx.db as unknown as TeamXDb,
          } as unknown as EnhancedAiDeps);
          repos.settingsRepo.set('query_expansion_enabled', false);
          const found = await enhancedAi?.retrieveContext('production.env', { companyId });
          expect(found?.passages).toEqual([]);

          fetched.mockClear();
          await ask('rag.rebuildAll');
          expect(sent()).not.toContain(PASSWORD);
          expect(passagesOf(fileId)).toEqual([]);
        },
      );

      /** Everything that a look-up finds in the index of a workspace. */
      async function found({ ragService }: Awaited<ReturnType<typeof startIndexing>>, of: string) {
        const input = { companyId: of, query: 'Which one do we use?', topK: 9, threshold: 0 };
        return (await ragService?.retrieve(input))?.map(({ sourceId }) => sourceId);
      }

      /** A file to delete, and whether a look-up finds it until then. */
      const toDelete = [
        {
          kind: 'an ordinary file',
          readable: true,
          index: async () => {
            const fileId = await upload('old.md', 'The red one.');
            await vi.waitFor(() => expect(passagesOf(fileId)).toHaveLength(1));
            return fileId;
          },
        },
        {
          kind: 'a file that can hold passwords',
          readable: false,
          index: inTheIndex['v3.7.0 indexed it'],
        },
      ];

      it.each(toDelete)('finds nothing of $kind while it is being deleted', async (file) => {
        const context = await startIndexing();
        const fileId = await file.index(context);
        const other = await upload('notes.md', 'The blue one.');
        await vi.waitFor(() => expect(passagesOf(other)).toHaveLength(1));
        const before = await found(context, companyId);
        expect(before?.sort()).toEqual((file.readable ? [fileId, other] : [other]).sort());
        let meanwhile: string[] | undefined;
        vi.mocked(unlink).mockImplementationOnce(async () => {
          expect(passagesOf(fileId)).toHaveLength(1);
          meanwhile = await found(context, companyId);
        });
        await vaultService.remove(fileId);
        expect(meanwhile).toEqual([other]);
        expect(passagesOf(fileId)).toEqual([]);
      });

      it.each(toDelete)(
        'finds nothing of $kind after a deletion that the index misses',
        async (file) => {
          const logged = vi.spyOn(console, 'error').mockReturnValue(undefined);
          const context = await startIndexing();
          const fileId = await file.index(context);
          const other = await upload('notes.md', 'The blue one.');
          await vi.waitFor(() => expect(passagesOf(other)).toHaveLength(1));
          const before = await found(context, companyId);
          expect(before?.sort()).toEqual((file.readable ? [fileId, other] : [other]).sort());
          vi.spyOn(bus, 'emit').mockImplementationOnce(() => {
            throw new Error('disk full');
          });
          await vaultService.remove(fileId);
          expect(logged).toHaveBeenCalledOnce();
          expect(passagesOf(fileId)).toHaveLength(1);
          expect(await found(context, companyId)).toEqual([other]);
        },
      );

      it('finds every other passage, each in its own workspace', async () => {
        const context = await startIndexing();
        const second = repos.companiesRepo.create({ name: 'Beta', slug: 'beta' });
        const here = await upload('notes.md', 'The blue one.');
        const there = await upload('notes.md', 'The red one.', second);
        const goal = { companyId, sourceType: 'goal', sourceId: 'g-1', content: 'Ship.' } as const;
        await context.ragService?.indexSource(goal);
        // As soon as the index has a passage, a look-up finds it.
        await vi.waitFor(() => expect(passagesOf(here)).toHaveLength(1));
        expect((await found(context, companyId))?.sort()).toEqual([here, 'g-1'].sort());
        await vi.waitFor(() => expect(passagesOf(there)).toHaveLength(1));
        expect(await found(context, second)).toEqual([there]);
      });
    });

    it('stops no chat: the employee answers with what its words alone find', async () => {
      const logged = vi.spyOn(console, 'warn').mockReturnValue(undefined);
      const { contextAssemblerService, contextPackerService } = await startOn(OLLAMA);
      const employeeId = repos.employeesRepo.create({
        companyId,
        rolePackId: 'pack',
        roleId: 'ic',
        roleMdSha: 'sha',
        level: 'ic',
        name: 'Iris',
        title: 'Engineer',
      });
      ticketsRepo.create({
        companyId,
        title: 'Repair the payment tests',
        description: '',
        priority: 'medium',
        reporterId: 'user',
        reporterKind: 'user',
      });
      /** What the model gets besides the conversation. */
      let read = '';
      const orchestrator = buildOrchestrator({
        ...repos,
        // The one of the app asks the open database for prices.
        runsRepo: createRunsRepo(ctx.db),
        bus,
        contextAssemblerService,
        contextPackerService,
        runInTransaction: (work) => ctx.db.transaction(work),
        calcCost: () => '0',
        resolveSystemPrompt: async () => 'system',
        resolveProvider: async () => ({
          providerName: 'other',
          model: 'm',
          stream: async function* ({ system }) {
            read = system ?? '';
            yield { delta: 'The build is green.' };
            yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
          },
        }),
        slots: 1,
      });
      async function ask(content: string) {
        const threadId = repos.threadsRepo.create({ companyId, kind: 'dm', createdBy: employeeId });
        const message = { threadId, authorId: 'rocky', authorKind: 'user', content } as const;
        const userMessageId = repos.messagesRepo.append(message);
        await orchestrator.enqueueChat({ threadId, employeeId, userMessageId });
        return repos.messagesRepo.listByThread(threadId).at(-1)?.content;
      }
      expect(await ask('Is the build green?')).toBe('The build is green.');
      const before = embedded();
      expect(before).toBeGreaterThan(0);

      saved = { ...OLLAMA, enabled: false } as Partial<ProviderConfig>;
      expect(await ask('And the payment tests?')).toBe('The build is green.');
      expect(read).toContain('Repair the payment tests');
      expect(embedded()).toBe(before);
      const failed = bus.replaySince(0).filter(({ type }) => type === 'work.failed');
      expect(failed).toEqual([]);
      expect(logged.mock.calls.map(([text]) => String(text))).toEqual([
        expect.stringContaining(OFF),
      ]);
    });
  });
});

it('has nothing to say while Retrieval is off', async () => {
  const context = await boot();
  registerRagIpcHandlers({ ...repos, ...context, ticketsRepo } as unknown as RagIpcDeps);
  const stats = await handlers.get('rag.stats')?.({}, companyId);
  expect(stats).toMatchObject({ enabled: false, problem: null });
});

/** A passage as the index keeps it. Its vector matches no question. */
function storePassage(sourceType: string, sourceId: string, owner = companyId) {
  repos.embeddingsRepo.upsert({
    id: `e-${sourceId}`,
    companyId: owner,
    sourceType,
    sourceId,
    chunkIndex: 0,
    contentText: 'a passage',
    embedding: Buffer.alloc(4),
    createdAt: 1,
  });
}

const indexedSources = () =>
  repos.companiesRepo
    .list()
    .flatMap(({ id }) => repos.embeddingsRepo.listByCompany(id))
    .map(({ sourceId }) => sourceId)
    .sort();

async function upload(name: string, content: string, owner = companyId): Promise<string> {
  const source = join(root, name);
  await writeFile(source, content);
  return vaultService.store(owner, source, 'user');
}

it('gives a turn on a ticket the files attached to it', async () => {
  const { contextAssemblerService } = await boot();
  const threadId = repos.threadsRepo.create({ companyId, kind: 'ticket', createdBy: 'user' });
  const ticketId = ticketsRepo.create({
    companyId,
    title: 'Fix the login page',
    description: 'See the brief.',
    priority: 'medium',
    reporterId: 'user',
    reporterKind: 'user',
  });
  ticketsRepo.setThreadId(ticketId, threadId);
  repos.ticketAttachmentsRepo.attach(ticketId, await upload('brief.md', 'Make it blue.'), 'user');

  const { blocks } = await contextAssemblerService.assembleThreadContext({ companyId, threadId });
  expect(blocks.map(({ body }) => body).join('\n')).toContain('Make it blue.');
});

/** Everything the index holds that can be deleted by itself. Messages, tickets and minutes go only with their workspace. */
const deletable = {
  vault_file: {
    create: () => upload('old.md', 'secret'),
    remove: (fileId: string) =>
      createProvidersDataHandlers({ vaultService } as unknown as HandlerContext).vaultDelete({
        fileId,
      }),
  },
  goal: {
    create: async () => repos.goalsRepo.create({ companyId, title: 'Old goal' }),
    remove: (goalId: string) => planning().goalsDelete({ goalId }),
  },
  project: {
    create: async () => repos.projectsRepo.create({ companyId, title: 'Old project' }),
    remove: (projectId: string) => planning().projectsDelete({ projectId }),
  },
};

const planning = () =>
  createPlanningHandlers(
    createHandlerContext({ ...repos, bus } as unknown as IpcHandlerDeps, () => {
      throw new Error('no other handler is needed');
    }),
  );

it.each(Object.entries(deletable))(
  'takes a deleted %s out of the search index, also while Retrieval is off',
  async (sourceType, { create, remove }) => {
    const { ragService } = await boot();
    expect(ragService).toBeNull();
    const [deleted, kept] = [await create(), 'something-else'];
    // Indexed while Retrieval was on.
    for (const sourceId of [deleted, kept]) storePassage(sourceType, sourceId);

    await remove(deleted);

    await vi.waitFor(() => expect(repos.embeddingsRepo.listBySource(deleted)).toEqual([]));
    expect(repos.embeddingsRepo.listBySource(kept)).toHaveLength(1);
  },
);

/** Up to v3.6.0 a deletion while Retrieval was off left these behind. An old backup brings them back. */
const leftBehind = ['vault_file', 'goal', 'project'];

it.each(['on', 'off'] as const)(
  'starts without the passages of what is gone, with Retrieval %s',
  async (retrieval) => {
    const other = repos.companiesRepo.create({ name: 'Other', slug: 'other' });
    const kept: string[] = [];
    for (const owner of [companyId, other]) {
      const existing = {
        vault_file: await upload(`${owner}.md`, 'text', owner),
        goal: repos.goalsRepo.create({ companyId: owner, title: 'A goal' }),
        project: repos.projectsRepo.create({ companyId: owner, title: 'A project' }),
        // Never judged: only the three above can be deleted by themselves.
        message: `message-${owner}`,
        ticket: `ticket-${owner}`,
        meeting_minutes: `minutes-${owner}`,
        kind_of_a_later_version: `later-${owner}`,
      };
      for (const [sourceType, sourceId] of Object.entries(existing)) {
        storePassage(sourceType, sourceId, owner);
        kept.push(sourceId);
      }
      for (const sourceType of leftBehind) {
        storePassage(sourceType, `gone-${sourceType}-${owner}`, owner);
      }
    }

    await boot(retrieval);

    expect(indexedSources()).toEqual(kept.sort());
  },
);

it('keeps what is gone from the Copilot, which searches the index by itself', async () => {
  // Other wordings of the question would come from a model.
  repos.settingsRepo.set('query_expansion_enabled', false);
  const { ragService: before } = await boot('on');
  const salaries = 'The salaries of the team';
  const fileId = await upload('salaries.md', salaries);
  const sources = [
    ...leftBehind.map((sourceType) => [sourceType, `gone-${sourceType}`] as const),
    ['vault_file', fileId] as const,
  ];
  for (const [sourceType, sourceId] of sources) {
    await before?.indexSource({
      companyId,
      sourceType: sourceType as 'vault_file',
      sourceId,
      content: salaries,
    });
  }

  const enhancedAi = bootEnhancedAi({
    ...repos,
    ...(await boot('on')),
    db: ctx.db as unknown as TeamXDb,
  } as unknown as EnhancedAiDeps);

  const found = await enhancedAi?.retrieveContext(salaries, { companyId });
  expect(found?.passages.map(({ sourceId }) => sourceId)).toEqual([fileId]);
});

it('starts also when the index cannot be cleaned, and then leaves it as it was', async () => {
  const logged = vi.spyOn(console, 'error').mockReturnValue(undefined);
  for (const sourceType of leftBehind) storePassage(sourceType, `gone-${sourceType}`);
  ctx.db.run(sql`
    CREATE TRIGGER broken BEFORE DELETE ON embeddings WHEN OLD.source_type = 'project'
    BEGIN SELECT RAISE(ABORT, 'the disk is full'); END
  `);

  const { contextAssemblerService } = await boot();

  expect(contextAssemblerService).toBeDefined();
  expect(indexedSources()).toHaveLength(leftBehind.length);
  expect(logged.mock.calls).toEqual([
    [expect.stringContaining('[rag]'), expect.objectContaining({ message: expect.any(String) })],
  ]);
  expect(String(logged.mock.calls[0]?.[1])).toContain('the disk is full');
});
