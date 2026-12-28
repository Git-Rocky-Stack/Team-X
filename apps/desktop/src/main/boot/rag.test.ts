/** What start-up wires for Retrieval and for the context of a turn. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  ctx.close();
  await rm(root, { recursive: true, force: true });
});

/** Boots as the app does. The settings of a new install leave Retrieval without a provider. */
async function boot() {
  const context = await bootRagAndContext({
    ...repos,
    ticketsRepo,
    vaultService,
    testMode: false,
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

async function upload(name: string, content: string): Promise<string> {
  const source = join(root, name);
  await writeFile(source, content);
  return vaultService.store(companyId, source, 'user');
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
    for (const sourceId of [deleted, kept]) {
      repos.embeddingsRepo.upsert({
        id: `e-${sourceId}`,
        companyId,
        sourceType,
        sourceId,
        chunkIndex: 0,
        contentText: 'a passage',
        embedding: Buffer.alloc(4),
        createdAt: 1,
      });
    }

    await remove(deleted);

    await vi.waitFor(() => expect(repos.embeddingsRepo.listBySource(deleted)).toEqual([]));
    expect(repos.embeddingsRepo.listBySource(kept)).toHaveLength(1);
  },
);
