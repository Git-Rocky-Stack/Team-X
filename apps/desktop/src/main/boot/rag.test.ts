/** What start-up wires for Retrieval and for the context of a turn. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TeamXDb } from '../db/client.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { type HandlerContext, createHandlerContext } from '../ipc/handlers/context.js';
import type { IpcHandlerDeps } from '../ipc/handlers/deps.js';
import { createPlanningHandlers } from '../ipc/handlers/planning.js';
import { createProvidersDataHandlers } from '../ipc/handlers/providers-data.js';
import { createEventBus } from '../orchestrator/event-bus.js';
import { createVaultService } from '../services/vault.js';

import { type EnhancedAiDeps, bootEnhancedAi } from './enhanced-ai.js';
import { type RagAndContextDeps, bootRagAndContext, startRagIndexer } from './rag.js';
import { type Repositories, createRepositories } from './repositories.js';
import { runtime } from './runtime-state.js';

vi.mock('electron', () => ({ app: { getPath: () => 'C:/nowhere' }, ipcMain: {} }));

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
