/** What the start of the app connects to the turns of the employees. */

import type { ProviderStreamFn } from '@team-x/provider-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TeamXDb } from '../db/client.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';
import { createEventBus } from '../orchestrator/event-bus.js';

import { type OrchestratorDeps, bootOrchestrator } from './orchestrator.js';
import { type Repositories, createRepositories } from './repositories.js';
import { runtime } from './runtime-state.js';

vi.mock('electron', () => ({ app: { getPath: () => 'C:/nowhere' } }));
// Prices are asked of the database that the app has open.
vi.mock('../services/providers.js', () => ({ getProvidersService: () => ({ get: () => null }) }));

describe('the start of the orchestrator', () => {
  let ctx: TestDbHandle;
  let repos: Repositories;
  let companyId: string;
  let iris: string;
  let reply: ProviderStreamFn;

  /** Starts it as `main/index.ts` does. A second call is the next start of the app. */
  function boot() {
    return bootOrchestrator({
      ...repos,
      testMode: true,
      bus: createEventBus({ repo: repos.eventsRepo }),
      roleLoader: { resolveSystemPrompt: async () => 'You are Iris.' },
      skillsService: { materializePromptBundle: async () => '' },
      runtimeProfilesService: { getProfileForEmployee: () => null },
      budgetGovernanceService: {
        recordRunSpend: async () => undefined,
        reevaluateCompanyPause: async () => undefined,
      },
      resolveProvider: async () => ({ providerName: 'test', model: 'm', stream: reply }),
      initialSlots: 1,
    } as unknown as OrchestratorDeps);
  }

  async function ask(orchestrator: ReturnType<typeof boot>) {
    const threadId = repos.threadsRepo.create({ companyId, kind: 'dm', createdBy: iris });
    const message = { threadId, authorId: 'rocky', authorKind: 'user', content: 'Hello' } as const;
    const userMessageId = repos.messagesRepo.append(message);
    await orchestrator.enqueueChat({ threadId, employeeId: iris, userMessageId });
  }
  const status = () => repos.employeesRepo.getById(iris)?.status;

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    ctx = await makeTestDb();
    repos = createRepositories(ctx.db as unknown as TeamXDb);
    companyId = repos.companiesRepo.create({ name: 'Acme', slug: 'acme' });
    iris = repos.employeesRepo.create({
      companyId,
      rolePackId: 'pack',
      roleId: 'ic',
      roleMdSha: 'sha',
      level: 'ic',
      name: 'Iris',
      title: 'Engineer',
    });
  });
  afterEach(() => {
    runtime.companyPausesInstance?.stop();
    runtime.companyPausesInstance = null;
    runtime.orchestrator = null;
    ctx.close();
  });

  it('keeps the error of a turn on the employee, also over a restart, until the next turn', async () => {
    reply = async function* () {
      yield { delta: '' };
      throw new Error('The model is out of order.');
    };
    await expect(ask(boot())).rejects.toThrow('The model is out of order.');
    expect(status()).toBe('error');

    const restarted = boot();
    expect(status()).toBe('error');
    let during: string | undefined;
    reply = async function* () {
      during = status();
      yield { delta: 'Hello.' };
      yield { done: true, usage: { promptTokens: 1, completionTokens: 1 } };
    };
    await ask(restarted);
    expect(during).toBe('idle');
    expect(status()).toBe('idle');
  });
});
