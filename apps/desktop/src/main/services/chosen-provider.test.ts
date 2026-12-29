/**
 * A provider that somebody chose and that cannot be used stops the work. Another one that is ready
 * never takes its place, because the work would go to a company that nobody chose for it.
 */

import type { PrivacyTier, ProviderConfig } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EmployeeRow } from '../db/repos/employees.js';

import { ChosenProviderUnusableError } from './chosen-provider.js';
import { PrivacyTierViolationError } from './privacy-guard.js';
import { buildEmbedAdapter, createProviderFactory } from './provider-factory.js';
import type { ProvidersService } from './providers.js';

const SECRET = 'The merger closes on Friday.';

const ANTHROPIC: ProviderConfig = {
  id: 'anthropic',
  name: 'Anthropic',
  kind: 'anthropic',
  privacyTier: 'proprietary-cloud',
  enabled: true,
};
const OLLAMA: ProviderConfig = {
  id: 'ollama-local',
  name: 'Ollama (Local)',
  kind: 'ollama',
  privacyTier: 'local',
  enabled: true,
};
const OFFICE: ProviderConfig = {
  id: 'office',
  name: 'Office server',
  kind: 'custom-openai',
  privacyTier: 'local',
  baseUrl: 'http://127.0.0.1:1234/v1',
  defaultModel: 'notes',
  enabled: true,
};

let rows: ProviderConfig[];
let keys: Record<string, string>;
let workspaceDefault: string | undefined;
let limit: PrivacyTier;
/** Every address that got a request. */
let asked: string[];
/** Every provider whose key was read. */
let unlocked: string[];

beforeEach(() => {
  rows = [ANTHROPIC, OLLAMA, OFFICE];
  keys = { anthropic: 'sk-ant', office: 'sk-office' };
  workspaceDefault = undefined;
  limit = 'proprietary-cloud';
  asked = [];
  unlocked = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    asked.push(String(input));
    throw new Error('no network in this test');
  });
});
afterEach(() => vi.restoreAllMocks());

const get = (id: string) => rows.find((row) => row.id === id) ?? null;
const keyOf = (id: string) => Object.entries(keys).find(([key]) => key === id)?.[1] ?? null;
const change = (id: string, fields: Partial<ProviderConfig>) => {
  rows = rows.map((row) => (row.id === id ? { ...row, ...fields } : row));
};

const deps = () => ({
  providersService: {
    get,
    isConfigured: async (id: string) => {
      const row = get(id);
      return row !== null && (row.privacyTier === 'local' || keyOf(id) !== null);
    },
  } as unknown as ProvidersService,
  secretsStore: {
    getApiKey: async (id: string) => {
      unlocked.push(id);
      return keyOf(id);
    },
  },
  companiesRepo: {
    getById: () => ({ settingsJson: JSON.stringify({ defaultProviderId: workspaceDefault }) }),
  },
  getMaxPrivacyTier: () => limit,
});

const employee = (fields: Partial<EmployeeRow> = {}) =>
  ({
    companyId: 'c',
    name: 'Iris',
    providerPref: null,
    modelPref: null,
    isSystem: false,
    ...fields,
  }) as EmployeeRow;

type Bound = Awaited<ReturnType<ReturnType<typeof createProviderFactory>['create']>>;

/** Why the work stopped. It fails when anything went out, or a key was read, on the way there. */
async function stopped(resolving: Promise<Bound>): Promise<Error> {
  try {
    const { stream } = await resolving;
    for await (const _ of stream({ system: '', messages: [{ role: 'user', content: SECRET }] }));
  } catch (error) {
    expect(asked).toEqual([]);
    return error as Error;
  }
  throw new Error('the work went out');
}

const factory = () => createProviderFactory(deps());

/** The ways a choice is made, and what the message calls the place. */
const CHOICES: Array<[string, string, (providerId: string) => Promise<Bound>]> = [
  [
    'an employee',
    'for Iris in Org, under Details',
    (providerPref) => factory().resolveForEmployee(employee({ providerPref })),
  ],
  [
    'the workspace default of an employee',
    'as Default provider in Workspace settings',
    (providerId) => {
      workspaceDefault = providerId;
      return factory().resolveForEmployee(employee());
    },
  ],
  [
    'the workspace default of Copilot',
    'as Default provider in Workspace settings',
    (providerId) => {
      workspaceDefault = providerId;
      return factory().resolveForEmployee(employee({ name: 'Copilot', isSystem: true }));
    },
  ],
  [
    'Enhanced AI',
    'as Helper provider in Settings, Providers, under Enhanced AI',
    (providerId) =>
      factory().create({
        providerId,
        chosenAt: 'as Helper provider in Settings, Providers, under Enhanced AI',
      }),
  ],
];

describe.each(CHOICES)('the provider that was chosen for %s', (_who, chosenAt, resolve) => {
  it('stops the work when it is switched off, although another one is ready', async () => {
    change('ollama-local', { enabled: false });
    const error = await stopped(resolve('ollama-local'));
    expect(error).toBeInstanceOf(ChosenProviderUnusableError);
    expect(error.message).toBe(
      `Ollama (Local) is switched off, so this request was not sent. Switch it on in Settings, Providers, or choose another provider ${chosenAt}.`,
    );
    expect(unlocked).toEqual([]);
  });

  it('stops the work when it is no longer there, and says what to do once it is back', async () => {
    const error = await stopped(resolve('groq'));
    expect(error).toBeInstanceOf(ChosenProviderUnusableError);
    expect(error.message).toBe(
      `The provider "groq" is not in Settings, Providers, so this request was not sent. Choose another provider ${chosenAt}. If you add this one again, switch it on and choose it there too.`,
    );
    expect(unlocked).toEqual([]);
  });

  it('does not name one that was removed by an id nobody has seen', async () => {
    const error = await stopped(resolve('dc92a4c1-6977-49a3-9b11-8aa9a1de849e'));
    expect(error.message).toBe(
      `The chosen provider is not in Settings, Providers, so this request was not sent. Choose another provider ${chosenAt}. If you add this one again, switch it on and choose it there too.`,
    );
    expect(unlocked).toEqual([]);
  });

  // A provider in the tier Local counts as ready without a key, so the second case got further.
  it.each([
    ['anthropic', 'Anthropic'],
    ['office', 'Office server'],
  ])('stops the work when %s has no key', async (id, name) => {
    keys = { ...keys, [id]: '' };
    if (id === 'anthropic') keys = { office: 'sk-office' };
    const error = await stopped(resolve(id));
    expect(error).toBeInstanceOf(ChosenProviderUnusableError);
    expect(error.message).toBe(
      `${name} has no API key, so this request was not sent. Enter its key in Settings, Providers, or choose another provider ${chosenAt}.`,
    );
  });

  it('stops the work when it has no address, and says where to choose the new one', async () => {
    change('office', { baseUrl: ' ' });
    const error = await stopped(resolve('office'));
    expect(error).toBeInstanceOf(ChosenProviderUnusableError);
    expect(error.message).toBe(
      `Office server has no server address. Add the provider again in Settings, Providers, with its address, and with the tier Local if it is your own server. Then switch it on, and choose it ${chosenAt}.`,
    );
    expect(unlocked).toEqual([]);
  });

  it('stops the work when it has no model', async () => {
    change('office', { defaultModel: undefined });
    const error = await stopped(resolve('office'));
    expect(error).toBeInstanceOf(ChosenProviderUnusableError);
    expect(error.message).toBe(
      'Office server has no default model, so this request was not sent. Enter the default model in Settings, Providers.',
    );
  });

  // Whoever reads "switch it on" first would do so, and then read that it is not allowed.
  it.each([{ enabled: true }, { enabled: false }])(
    'names the limit when it is above it, with %o',
    async (fields) => {
      limit = 'local';
      change('anthropic', fields);
      const error = await stopped(resolve('anthropic'));
      expect(error).toBeInstanceOf(PrivacyTierViolationError);
      expect(error.message).toMatch(
        /^Provider "Anthropic \(.+\)" is Proprietary Cloud-tier, but Settings, Privacy allows Local Only\. Choose a local provider \(Ollama\) .+ or raise the privacy tier\.$/,
      );
      if (_who !== 'an employee' && !_who.endsWith('of an employee')) {
        expect(error.message).toContain(`(Ollama) ${chosenAt}, or raise`);
      }
      expect(unlocked).toEqual([]);
    },
  );

  it('says where to choose it again when its address cannot be read', async () => {
    limit = 'local';
    change('office', { baseUrl: 'box.lan:1234/v1' });
    expect((await stopped(resolve('office'))).message).toContain(
      ` Then switch it on, and choose it ${chosenAt}.`,
    );
  });
});

describe('two choices', () => {
  it('uses the one of the employee, and not the default of the workspace when that fails', async () => {
    workspaceDefault = 'office';
    change('ollama-local', { enabled: false });
    const mine = factory().resolveForEmployee(employee({ providerPref: 'ollama-local' }));
    expect((await stopped(mine)).message).toMatch(/^Ollama \(Local\) is switched off, /);
    expect(unlocked).toEqual([]);
  });

  it('does not look at the default of the workspace when the employee has one', async () => {
    workspaceDefault = 'groq';
    const mine = await factory().resolveForEmployee(employee({ providerPref: 'ollama-local' }));
    expect(mine.providerName).toBe('ollama-local');
  });
});

describe('without a choice', () => {
  it.each([
    ['Anthropic when it is ready', {}, 'anthropic'],
    ['Ollama when Anthropic is switched off', { enabled: false }, 'ollama-local'],
  ])('the built-in ones serve as before: %s', async (_what, fields, expected) => {
    change('anthropic', fields);
    expect((await factory().resolveForEmployee(employee())).providerName).toBe(expected);
  });

  it('says where to choose the one that is added again for a built-in one', async () => {
    limit = 'local';
    change('ollama-local', { baseUrl: 'box.lan:11434' });
    expect((await stopped(factory().resolveForEmployee(employee()))).message).toContain(
      ' Then switch it on, and choose it as Default provider in Workspace settings.',
    );
  });
});

it('gives the test of a connection no place to choose, because nothing was chosen there', async () => {
  change('anthropic', { enabled: false });
  expect((await stopped(factory().create({ providerId: 'anthropic' }))).message).toBe(
    'Anthropic is switched off, so this request was not sent. Switch it on in Settings, Providers.',
  );
  change('office', { baseUrl: undefined });
  expect((await stopped(factory().create({ providerId: 'office' }))).message).toContain(
    ' Then switch it on, and choose it where this one was chosen.',
  );
});

describe('the provider that was chosen for Retrieval', () => {
  const build = (provider: string) =>
    buildEmbedAdapter({ ...deps(), provider, model: 'nomic-embed-text', dimension: 3 });
  const CHOOSE = 'choose another provider as Embedding provider in Settings, Providers, under';
  const RESTART = 'Retrieval. Then restart Team-X, and press Rebuild to add what is missing.';

  it.each([
    [
      'ollama-local',
      () => change('ollama-local', { enabled: false }),
      `Ollama (Local) is switched off, so nothing is looked up. Switch it on in Settings, Providers, or ${CHOOSE} ${RESTART}`,
    ],
    [
      'groq',
      () => undefined,
      `The provider "groq" is not in Settings, Providers, so nothing is looked up. Choose another provider as Embedding provider in Settings, Providers, under Retrieval. If you add this one again, switch it on and choose it there too. Then restart Team-X, and press Rebuild to add what is missing.`,
    ],
    [
      'office',
      () => {
        keys = {};
      },
      `Office server has no API key, so nothing is looked up. Enter its key in Settings, Providers, or ${CHOOSE} ${RESTART}`,
    ],
    [
      'anthropic',
      () => undefined,
      `Anthropic makes no embeddings, so nothing is looked up. Choose another provider as Embedding provider in Settings, Providers, under ${RESTART}`,
    ],
  ])('is named when it cannot be used: %s', async (id, setUp, message) => {
    setUp();
    const error = await build(id).catch((reason) => reason);
    expect(error).toBeInstanceOf(ChosenProviderUnusableError);
    expect(error.message).toBe(message);
    expect(asked).toEqual([]);
  });
});
