import type { PrivacyTier, RuntimeProfile } from '@team-x/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EmployeeRow } from '../db/repos/employees.js';

import { ChosenProviderUnusableError } from './chosen-provider.js';
import {
  type ExternalRuntimeAdapters,
  createExternalRuntimeAdapters,
} from './external-runtime-adapters.js';
import { PrivacyTierViolationError } from './privacy-guard.js';
import { createRuntimeProfileProviderService } from './runtime-profile-provider-service.js';

function makeEmployee(): EmployeeRow {
  return {
    id: 'employee-1',
    companyId: 'company-1',
    rolePackId: 'strategia-official',
    roleId: 'ceo',
    roleMdSha: 'sha',
    level: 'officer',
    name: 'Iris',
    title: 'CEO',
    status: 'idle',
    modelPref: null,
    providerPref: null,
    toolsAllowedJson: '[]',
    toolsDeniedJson: '[]',
    avatar: null,
    isSystem: false,
    createdAt: 1,
  };
}

function makeProfile(
  kind: RuntimeProfile['kind'],
  config: Record<string, unknown>,
): RuntimeProfile {
  return {
    id: `profile-${kind}`,
    companyId: 'company-1',
    name: `Profile ${kind}`,
    slug: `profile-${kind}`,
    kind,
    enabled: true,
    config,
    lastHealthStatus: 'healthy',
    lastHealthMessage: null,
    lastValidatedAt: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('runtime profile provider service', () => {
  it('uses direct external adapters for execution-backed runtime profiles', async () => {
    const employee = makeEmployee();
    const providerFactory = {
      create: vi.fn(),
      resolveForEmployee: vi.fn(async () => ({
        providerName: 'anthropic',
        providerKind: 'anthropic',
        model: 'claude-haiku-4-5',
        stream: vi.fn(),
      })),
    };
    const externalRuntimeAdapters = {
      createResolvedProvider: vi.fn(() => ({
        providerName: 'runtime:bash',
        providerKind: 'bash',
        model: 'profile-bash',
        stream: vi.fn(),
      })),
    };
    const service = createRuntimeProfileProviderService({
      runtimeProfilesService: {
        getProfileForEmployee: vi.fn(() =>
          makeProfile('bash', { command: 'C:\\Tools\\runtime.cmd' }),
        ),
      } as never,
      providerFactory: providerFactory as never,
      externalRuntimeAdapters,
    });

    const result = await service.resolveForEmployee(employee);

    expect(externalRuntimeAdapters.createResolvedProvider).toHaveBeenCalled();
    expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
    expect(result.providerName).toBe('runtime:bash');
    // Its budget pays for the call.
    expect(result.runtimeProfileId).toBe('profile-bash');
  });

  it('uses configured codex-style adapters instead of falling through to the internal provider path', async () => {
    const employee = makeEmployee();
    const providerFactory = {
      create: vi.fn(),
      resolveForEmployee: vi.fn(async () => ({
        providerName: 'anthropic',
        providerKind: 'anthropic',
        model: 'claude-haiku-4-5',
        stream: vi.fn(),
      })),
    };
    const externalRuntimeAdapters = {
      createResolvedProvider: vi.fn(() => ({
        providerName: 'runtime:codex',
        providerKind: 'codex',
        model: 'profile-codex',
        stream: vi.fn(),
      })),
    };
    const service = createRuntimeProfileProviderService({
      runtimeProfilesService: {
        getProfileForEmployee: vi.fn(() =>
          makeProfile('codex', {
            command: 'codex',
          }),
        ),
      } as never,
      providerFactory: providerFactory as never,
      externalRuntimeAdapters,
    });

    const result = await service.resolveForEmployee(employee);

    expect(externalRuntimeAdapters.createResolvedProvider).toHaveBeenCalled();
    expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
    expect(result.providerName).toBe('runtime:codex');
  });

  it('applies runtime-profile provider and model overrides for teamx-internal bindings', async () => {
    const employee = makeEmployee();
    const providerFactory = {
      create: vi.fn(async ({ providerId, model }: { providerId: string; model?: string }) => ({
        providerName: providerId,
        providerKind: providerId,
        model: model ?? 'fallback',
        stream: vi.fn(),
      })),
      resolveForEmployee: vi.fn(),
    };
    const service = createRuntimeProfileProviderService({
      runtimeProfilesService: {
        getProfileForEmployee: vi.fn(() =>
          makeProfile('teamx-internal', {
            providerId: 'ollama-local',
            model: 'llama3.1:8b',
          }),
        ),
      } as never,
      providerFactory: providerFactory as never,
      externalRuntimeAdapters: {
        createResolvedProvider: vi.fn(),
      },
    });

    const result = await service.resolveForEmployee(employee);

    expect(providerFactory.create).toHaveBeenCalledWith({
      providerId: 'ollama-local',
      model: 'llama3.1:8b',
      chosenAt: 'for Profile teamx-internal in Autonomy, Runtimes',
      modelSetting: 'model for Profile teamx-internal in Autonomy, Runtimes',
    });
    expect(result.providerName).toBe('ollama-local');
    expect(result.model).toBe('llama3.1:8b');
  });

  it('lets a runtime outside Team-X keep its own model', async () => {
    const providerFactory = { create: vi.fn(), resolveForEmployee: vi.fn() };
    const service = createRuntimeProfileProviderService({
      runtimeProfilesService: { getProfileForEmployee: () => makeProfile('codex', {}) } as never,
      providerFactory: providerFactory as never,
      externalRuntimeAdapters: {
        createResolvedProvider: () => ({
          providerName: 'runtime:codex',
          providerKind: 'codex',
          model: 'codex',
          stream: vi.fn(),
        }),
      },
    });

    const result = await service.resolveForEmployee(makeEmployee(), {
      model: 'llama3.1:8b',
      modelSetting: 'Helper model',
    });

    expect(result).toMatchObject({ providerName: 'runtime:codex', model: 'codex' });
    expect(providerFactory.create).not.toHaveBeenCalled();
    expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
  });
});

// It used to go to the employee's own provider: the work that was meant for a program on this
// computer went to a company in the cloud.
describe('a runtime that was chosen and cannot be used', () => {
  function serviceFor(profile: RuntimeProfile) {
    const providerFactory = { create: vi.fn(), resolveForEmployee: vi.fn(async () => ({})) };
    const service = createRuntimeProfileProviderService({
      runtimeProfilesService: { getProfileForEmployee: () => profile } as never,
      providerFactory: providerFactory as never,
      externalRuntimeAdapters: createExternalRuntimeAdapters({ userDataDir: 'unused' } as never),
      getMaxPrivacyTier: () => 'proprietary-cloud',
    });
    return { service, providerFactory };
  }
  const OR_ANOTHER =
    'in Autonomy, Runtimes, or choose another Runtime profile, or None, for Iris in Org, under Details.';

  it.each(['codex', 'claude-code', 'cursor', 'bash', 'http'] as const)(
    'stops the work when it is off: %s',
    async (kind) => {
      const profile = makeProfile(kind, { command: 'run', baseUrl: 'http://127.0.0.1:1' });
      const { service, providerFactory } = serviceFor({ ...profile, enabled: false });
      const error = await service.resolveForEmployee(makeEmployee()).catch((reason) => reason);
      expect(error).toBeInstanceOf(ChosenProviderUnusableError);
      expect(error.message).toBe(
        `The runtime Profile ${kind} is switched off, so this request was not sent. Switch it on ${OR_ANOTHER}`,
      );
      expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['bash', 'command', 'Enter one'],
    ['http', 'Base URL', 'Enter one'],
    ['codex', 'command and no endpoint URL', 'Enter one of them'],
    ['claude-code', 'command and no endpoint URL', 'Enter one of them'],
    ['cursor', 'command and no endpoint URL', 'Enter one of them'],
  ] as const)('stops the work when a %s runtime has no %s', async (kind, lacks, enter) => {
    const { service, providerFactory } = serviceFor(makeProfile(kind, { command: ' ' }));
    const error = await service.resolveForEmployee(makeEmployee()).catch((reason) => reason);
    expect(error).toBeInstanceOf(ChosenProviderUnusableError);
    expect(error.message).toBe(
      `The runtime Profile ${kind} has no ${lacks}, so this request was not sent. ${enter} ${OR_ANOTHER}`,
    );
    expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
  });

  it('stops the work when its kind is not known', async () => {
    const { service, providerFactory } = serviceFor(makeProfile('gemini' as never, {}));
    await expect(service.resolveForEmployee(makeEmployee())).rejects.toBeInstanceOf(
      ChosenProviderUnusableError,
    );
    expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
  });

  it('leaves the employee their own provider when a built-in runtime is off', async () => {
    const profile = makeProfile('teamx-internal', { providerId: 'ollama-local' });
    const { service, providerFactory } = serviceFor({ ...profile, enabled: false });
    await service.resolveForEmployee(makeEmployee());
    expect(providerFactory.resolveForEmployee).toHaveBeenCalledTimes(1);
    expect(providerFactory.create).not.toHaveBeenCalled();
  });
});

describe('runtime profile provider service — privacy tier', () => {
  // External runtimes used to bypass Settings → Privacy entirely: the tier
  // check lived only in the provider factory, and a Codex / Claude Code /
  // Cursor / command / HTTP profile never goes through it.
  function harness(
    profile: RuntimeProfile,
    maxTier: PrivacyTier,
    lookup?: (host: string) => Promise<Array<{ address: string; family: number }>>,
  ) {
    const providerFactory = {
      create: vi.fn(),
      resolveForEmployee: vi.fn(async () => ({
        providerName: 'ollama-local',
        providerKind: 'ollama',
        model: 'llama3.1:8b',
        stream: vi.fn(),
      })),
    };
    const stream = vi.fn();
    const externalRuntimeAdapters = {
      createResolvedProvider: vi.fn<ExternalRuntimeAdapters['createResolvedProvider']>(() => ({
        providerName: `runtime:${profile.kind}`,
        providerKind: profile.kind,
        model: profile.slug,
        stream,
      })),
    };
    const service = createRuntimeProfileProviderService({
      runtimeProfilesService: { getProfileForEmployee: vi.fn(() => profile) } as never,
      providerFactory: providerFactory as never,
      externalRuntimeAdapters,
      getMaxPrivacyTier: () => maxTier,
      ...(lookup ? { lookup } : {}),
    });
    return { service, providerFactory, stream, externalRuntimeAdapters };
  }

  // Audit 2026-10-07 P1-3: when Privacy forbids cloud, the runtime that is
  // allowed to run must also be held to the LAN at connect time, not just
  // when its host was classified.
  it('holds the runtime to the local network whenever the tier forbids cloud', async () => {
    const lookup = vi.fn(async () => [{ address: '192.168.1.40', family: 4 }]);
    for (const [tier, localOnly] of [
      ['local', true],
      ['open-source-cloud', true],
      ['proprietary-cloud', false],
    ] as const) {
      const { service, externalRuntimeAdapters } = harness(
        makeProfile('http', { baseUrl: 'http://bench-rig:8080' }),
        tier,
        lookup,
      );
      await service.resolveForEmployee(makeEmployee());
      const [[args] = []] = externalRuntimeAdapters.createResolvedProvider.mock.calls;
      await expect(args?.checkPrivacy?.()).resolves.toEqual({ localOnly });
    }
  });

  it.each(['codex', 'claude-code', 'cursor'] as const)(
    'refuses a %s profile under Local Only, naming the profile and the setting',
    async (kind) => {
      const { service, providerFactory } = harness(makeProfile(kind, { command: kind }), 'local');

      const err = await service.resolveForEmployee(makeEmployee()).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(PrivacyTierViolationError);
      expect((err as Error).message).toMatch(
        new RegExp(`^Runtime profile "Profile ${kind} \\(.+\\)" is Proprietary Cloud-tier`),
      );
      expect((err as Error).message).toContain('Settings, Privacy allows Local Only');
      // Refused, never silently re-routed to another provider.
      expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
    },
  );

  it('treats a vendor CLI reached through an endpoint URL as cloud too', async () => {
    const { service } = harness(
      makeProfile('codex', { endpointUrl: 'http://127.0.0.1:9000' }),
      'open-source-cloud',
    );

    await expect(service.resolveForEmployee(makeEmployee())).rejects.toBeInstanceOf(
      PrivacyTierViolationError,
    );
  });

  it('allows every runtime under All Providers without resolving any host', async () => {
    const lookup = vi.fn();
    const { service } = harness(
      makeProfile('http', { baseUrl: 'https://agents.example.com' }),
      'proprietary-cloud',
      lookup,
    );

    await expect(service.resolveForEmployee(makeEmployee())).resolves.toMatchObject({
      providerName: 'runtime:http',
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('refuses a command runtime under Local Only, because its destination is unknown', async () => {
    const { service } = harness(makeProfile('bash', { command: './run.sh' }), 'local');

    await expect(service.resolveForEmployee(makeEmployee())).rejects.toThrow(
      /Runtime profile "Profile bash \(command\)".*cannot confirm/,
    );
  });

  it('allows an HTTP runtime on loopback under Local Only', async () => {
    const { service } = harness(
      makeProfile('http', { baseUrl: 'http://127.0.0.1:8080/run' }),
      'local',
    );

    await expect(service.resolveForEmployee(makeEmployee())).resolves.toMatchObject({
      providerName: 'runtime:http',
    });
  });

  it('allows an HTTP runtime whose LAN name resolves only to private addresses', async () => {
    const lookup = vi.fn(async () => [{ address: '192.168.1.40', family: 4 }]);
    const { service } = harness(
      makeProfile('http', { baseUrl: 'http://bench-rig:8080' }),
      'local',
      lookup,
    );

    await expect(service.resolveForEmployee(makeEmployee())).resolves.toMatchObject({
      providerName: 'runtime:http',
    });
    expect(lookup).toHaveBeenCalledWith('bench-rig', { all: true });
  });

  it('refuses an HTTP runtime whose LAN name resolves to a public address', async () => {
    const lookup = vi.fn(async () => [{ address: '8.8.8.8', family: 4 }]);
    const { service } = harness(
      makeProfile('http', { baseUrl: 'http://bench-rig:8080' }),
      'local',
      lookup,
    );

    await expect(service.resolveForEmployee(makeEmployee())).rejects.toThrow(
      /"bench-rig" resolves to 8\.8\.8\.8/,
    );
  });

  // A higher limit would not help: no request can go to such an address.
  it.each(['127.0.0.1:8787', 'localhost:8787/run', 'ftp://box/run', undefined])(
    'refuses an HTTP runtime at %s, and says nothing of the limit',
    async (baseUrl) => {
      const { service } = harness(makeProfile('http', { baseUrl }), 'local');
      const refused = service.resolveForEmployee(makeEmployee());
      await expect(refused).rejects.toBeInstanceOf(PrivacyTierViolationError);
      await expect(refused).rejects.toThrow(
        /^Team-X cannot read the address of Profile http, so this request was not sent\. In Autonomy, Runtimes, give it a Base URL that starts with http:\/\/ or https:\/\/\.$/,
      );
    },
  );

  it('refuses a public HTTP runtime under Open-Source Cloud', async () => {
    const { service } = harness(
      makeProfile('http', { baseUrl: 'https://agents.example.com' }),
      'open-source-cloud',
    );

    await expect(service.resolveForEmployee(makeEmployee())).rejects.toThrow(
      /is Proprietary Cloud-tier, but Settings, Privacy allows Open-Source Cloud/,
    );
  });

  it('never starts a refused runtime', async () => {
    const { service, stream } = harness(makeProfile('codex', { command: 'codex' }), 'local');

    await service.resolveForEmployee(makeEmployee()).catch(() => undefined);

    expect(stream).not.toHaveBeenCalled();
  });

  it('says what to choose instead, since a provider alone changes nothing', async () => {
    const { service } = harness(makeProfile('codex', { command: 'codex' }), 'local');
    await expect(service.resolveForEmployee(makeEmployee())).rejects.toThrow(
      / In Org, under Details, choose None as Runtime profile and a local provider \(Ollama\) for this employee, or raise the privacy tier\.$/,
    );
  });

  // It used to be left to the provider factory, which picked a provider of its own.
  it('does not leave a profile without a command to the provider factory', async () => {
    const { service, providerFactory, externalRuntimeAdapters } = harness(
      makeProfile('codex', {}),
      'local',
    );
    externalRuntimeAdapters.createResolvedProvider.mockReturnValue(null);

    await expect(service.resolveForEmployee(makeEmployee())).rejects.toBeInstanceOf(
      ChosenProviderUnusableError,
    );
    expect(providerFactory.resolveForEmployee).not.toHaveBeenCalled();
  });
});

describe('runtime profile provider service: a limit that is lowered before the work goes out', () => {
  let limit: PrivacyTier;
  /** Runs while the runtime gets ready, the last thing before the work goes out. */
  let gettingReady: (() => void) | undefined;
  const reply = () => new Response(JSON.stringify({ text: 'ok' }));
  const fetchFn = vi.fn(async () => reply());
  const localNetworkFetchFn = vi.fn(async () => reply());
  const spawnFn = vi.fn(() => {
    throw new Error('started');
  });

  beforeEach(() => {
    limit = 'proprietary-cloud';
    gettingReady = undefined;
    vi.clearAllMocks();
  });

  async function start(profile: RuntimeProfile) {
    const service = createRuntimeProfileProviderService({
      runtimeProfilesService: { getProfileForEmployee: () => profile } as never,
      providerFactory: {} as never,
      externalRuntimeAdapters: createExternalRuntimeAdapters({
        fetchFn,
        localNetworkFetchFn,
        spawnFn: spawnFn as never,
        userDataDir: 'unused',
        ensureWorkspaceFn: async () => {
          gettingReady?.();
          return { root: 'r', home: 'h', workspace: 'w', logs: 'l', tmp: 't' } as never;
        },
      }),
      getMaxPrivacyTier: () => limit,
      lookup: async () => [{ address: '192.168.1.40', family: 4 }],
    });
    const { stream } = await service.resolveForEmployee(makeEmployee());
    return async () => {
      for await (const _ of stream({ system: 's', messages: [{ role: 'user', content: 'hi' }] }));
    };
  }

  const FORBIDDEN = [
    ['codex', { command: 'codex' }],
    ['claude-code', { endpointUrl: 'http://127.0.0.1:9000' }],
    ['bash', { command: './run.sh' }],
    ['http', { baseUrl: 'https://agents.example.com' }],
  ] as const;

  it.each(
    FORBIDDEN.flatMap((row) => [
      [...row, 'local'] as const,
      [...row, 'open-source-cloud'] as const,
    ]),
  )('starts no %s runtime with %j under %s', async (kind, config, lowered) => {
    const run = await start(makeProfile(kind, config));
    limit = lowered;
    await expect(run()).rejects.toBeInstanceOf(PrivacyTierViolationError);
    expect([fetchFn, localNetworkFetchFn, spawnFn].flatMap(({ mock }) => mock.calls)).toEqual([]);
  });

  it.each(FORBIDDEN)(
    'looks when a %s runtime with %j is ready, not before',
    async (kind, config) => {
      const run = await start(makeProfile(kind, config));
      gettingReady = () => {
        limit = 'local';
      };
      await expect(run()).rejects.toThrow('Settings, Privacy allows Local Only');
      expect([fetchFn, localNetworkFetchFn, spawnFn].flatMap(({ mock }) => mock.calls)).toEqual([]);
    },
  );

  it('keeps a runtime on the local network from then on', async () => {
    const run = await start(makeProfile('http', { baseUrl: 'http://bench-rig:8080' }));
    limit = 'local';
    await run();
    expect(localNetworkFetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('starts one that the limit still allows', async () => {
    const run = await start(makeProfile('bash', { command: './run.sh' }));
    await expect(run()).rejects.toThrow('started');
    expect(spawnFn).toHaveBeenCalledTimes(1);
  });
});
