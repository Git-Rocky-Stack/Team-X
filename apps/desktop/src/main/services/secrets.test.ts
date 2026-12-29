import { spawnSync } from 'node:child_process';

import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * In-memory stand-in for the OS keychain. The real keytar module is a native
 * binding that talks to Windows Credential Manager / macOS Keychain / libsecret
 * and is intentionally not loaded under Vitest: unit tests must never touch the
 * host's real credential store. Entries are keyed as
 * `${service}:${account}` so assertions can introspect the exact composite
 * account key the production code writes.
 */
const store = new Map<string, string>();

/**
 * The shape Node gives the real package: everything on `default`, and by name
 * only `getPassword`. A stand-in that offered every function by name hid for
 * eight months that no key could be saved.
 */
vi.mock('keytar', () => {
  const keytar = {
    getPassword: async (service: string, account: string): Promise<string | null> =>
      store.get(`${service}:${account}`) ?? null,
    setPassword: async (service: string, account: string, password: string): Promise<void> => {
      store.set(`${service}:${account}`, password);
    },
    deletePassword: async (service: string, account: string): Promise<boolean> =>
      store.delete(`${service}:${account}`),
  };
  return { default: keytar, getPassword: keytar.getPassword };
});

// Import AFTER vi.mock so the module under test receives the mocked keytar.
// (vi.mock is hoisted by Vitest so the ordering here is cosmetic, but the
// explicit comment makes the TDD intent visible at a glance.)
import { SecretsStore } from './secrets.js';

describe('SecretsStore', () => {
  beforeEach(() => {
    store.clear();
  });

  describe('getApiKey', () => {
    it('returns null for a provider with no stored key', async () => {
      const secrets = new SecretsStore();
      expect(await secrets.getApiKey('openai')).toBeNull();
    });

    it('returns the stored key after setApiKey', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('anthropic', 'sk-ant-test-123');
      expect(await secrets.getApiKey('anthropic')).toBe('sk-ant-test-123');
    });

    it('throws a descriptive error when providerId is empty', async () => {
      const secrets = new SecretsStore();
      await expect(secrets.getApiKey('')).rejects.toThrow(/providerId is required/);
    });
  });

  describe('setApiKey', () => {
    it('persists the key under a deterministic "team-x" service + "provider:<id>" account', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('anthropic', 'sk-ant-live');
      // Contract: the store keys the value under service="team-x",
      // account="provider:anthropic". This namespacing reserves "provider:"
      // for LLM provider keys and leaves room for future namespaces
      // (e.g. "mcp:<server>") without collision.
      expect(store.get('team-x:provider:anthropic')).toBe('sk-ant-live');
    });

    it('overwrites an existing key for the same provider', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('groq', 'sk-first');
      await secrets.setApiKey('groq', 'sk-second');
      expect(await secrets.getApiKey('groq')).toBe('sk-second');
    });

    it('keeps keys for different providers isolated from each other', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('anthropic', 'sk-ant');
      await secrets.setApiKey('openai', 'sk-oai');
      expect(await secrets.getApiKey('anthropic')).toBe('sk-ant');
      expect(await secrets.getApiKey('openai')).toBe('sk-oai');
    });

    it('throws a descriptive error when providerId is empty (keytar does not catch this)', async () => {
      // Without the assertProviderId guard, `providerAccount('')` returns
      // `"provider:"` — which is non-empty, so keytar's own `checkRequired`
      // would NOT catch it and the garbage key would silently land under
      // account=`provider:` in the real keychain.
      const secrets = new SecretsStore();
      await expect(secrets.setApiKey('', 'sk-should-never-store')).rejects.toThrow(
        /providerId is required/,
      );
    });

    it('does not leak the empty-providerId misuse into the store', async () => {
      const secrets = new SecretsStore();
      await expect(secrets.setApiKey('', 'sk-should-never-store')).rejects.toThrow();
      // Nothing should have been written to the mock store.
      expect(store.size).toBe(0);
    });
  });

  describe('deleteApiKey', () => {
    it('removes the key and returns true when a key existed', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('together', 'sk-tog');
      await expect(secrets.deleteApiKey('together')).resolves.toBe(true);
      expect(await secrets.getApiKey('together')).toBeNull();
    });

    it('returns false when deleting a provider with no stored key (idempotent)', async () => {
      const secrets = new SecretsStore();
      await expect(secrets.deleteApiKey('fireworks')).resolves.toBe(false);
    });

    it('only deletes the targeted provider, leaving others untouched', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('anthropic', 'sk-ant');
      await secrets.setApiKey('openai', 'sk-oai');
      await expect(secrets.deleteApiKey('anthropic')).resolves.toBe(true);
      expect(await secrets.getApiKey('anthropic')).toBeNull();
      expect(await secrets.getApiKey('openai')).toBe('sk-oai');
    });

    it('throws a descriptive error when providerId is empty', async () => {
      const secrets = new SecretsStore();
      await expect(secrets.deleteApiKey('')).rejects.toThrow(/providerId is required/);
    });
  });
  // -------------------------------------------------------------------------
  // Endpoint auth headers (localGguf.endpoint.*)
  //
  // `local_model_endpoints.auth_header_key_ref` stores a *reference*, never the
  // secret. The reachability probe needs the real header value, so the keychain
  // gains an `endpoint:<ref>` namespace alongside `provider:<id>`. The two must
  // not be able to collide or read each other's entries.
  // -------------------------------------------------------------------------
  describe('endpoint auth headers', () => {
    it('returns null for a reference with no stored header', async () => {
      const secrets = new SecretsStore();
      expect(await secrets.getEndpointAuthHeader('bench-rig')).toBeNull();
    });

    it('round-trips a stored header value', async () => {
      const secrets = new SecretsStore();
      await secrets.setEndpointAuthHeader('bench-rig', 'Bearer lan-token-123');
      expect(await secrets.getEndpointAuthHeader('bench-rig')).toBe('Bearer lan-token-123');
    });

    it('stores under a "team-x" service + "endpoint:<ref>" account', async () => {
      const secrets = new SecretsStore();
      await secrets.setEndpointAuthHeader('bench-rig', 'Bearer x');
      expect(store.get('team-x:endpoint:bench-rig')).toBe('Bearer x');
    });

    it('does not collide with a provider key of the same name', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('bench-rig', 'sk-provider');
      await secrets.setEndpointAuthHeader('bench-rig', 'Bearer endpoint');
      expect(await secrets.getApiKey('bench-rig')).toBe('sk-provider');
      expect(await secrets.getEndpointAuthHeader('bench-rig')).toBe('Bearer endpoint');
    });

    it('deletes a stored header and reports whether one existed', async () => {
      const secrets = new SecretsStore();
      await secrets.setEndpointAuthHeader('bench-rig', 'Bearer x');
      await expect(secrets.deleteEndpointAuthHeader('bench-rig')).resolves.toBe(true);
      expect(await secrets.getEndpointAuthHeader('bench-rig')).toBeNull();
      await expect(secrets.deleteEndpointAuthHeader('bench-rig')).resolves.toBe(false);
    });

    it('rejects an empty reference rather than writing under a bare "endpoint:" key', async () => {
      const secrets = new SecretsStore();
      await expect(secrets.getEndpointAuthHeader('')).rejects.toThrow(/keyRef is required/);
      await expect(secrets.setEndpointAuthHeader('  ', 'v')).rejects.toThrow(/keyRef is required/);
      await expect(secrets.deleteEndpointAuthHeader('')).rejects.toThrow(/keyRef is required/);
      expect(store.size).toBe(0);
    });
  });
  // -------------------------------------------------------------------------
  // Hugging Face token (localGguf.hf.*)
  //
  // `LocalGgufRuntimeSettings.hfTokenKeyRef` names a keychain entry, never the
  // token. The HF browser needs the real token for gated repos and for the
  // higher authenticated rate limit.
  // -------------------------------------------------------------------------
  describe('Hugging Face tokens', () => {
    it('returns null for a reference with no stored token', async () => {
      const secrets = new SecretsStore();
      expect(await secrets.getHfToken('default')).toBeNull();
    });

    it('round-trips a stored token', async () => {
      const secrets = new SecretsStore();
      await secrets.setHfToken('default', 'hf_abc123');
      expect(await secrets.getHfToken('default')).toBe('hf_abc123');
    });

    it('stores under a "team-x" service + "hf:<ref>" account', async () => {
      const secrets = new SecretsStore();
      await secrets.setHfToken('default', 'hf_abc123');
      expect(store.get('team-x:hf:default')).toBe('hf_abc123');
    });

    it('shares no namespace with provider keys or endpoint headers', async () => {
      const secrets = new SecretsStore();
      await secrets.setApiKey('default', 'sk-provider');
      await secrets.setEndpointAuthHeader('default', 'Bearer endpoint');
      await secrets.setHfToken('default', 'hf_token');

      expect(await secrets.getApiKey('default')).toBe('sk-provider');
      expect(await secrets.getEndpointAuthHeader('default')).toBe('Bearer endpoint');
      expect(await secrets.getHfToken('default')).toBe('hf_token');
    });

    it('deletes a stored token and reports whether one existed', async () => {
      const secrets = new SecretsStore();
      await secrets.setHfToken('default', 'hf_abc123');
      await expect(secrets.deleteHfToken('default')).resolves.toBe(true);
      expect(await secrets.getHfToken('default')).toBeNull();
      await expect(secrets.deleteHfToken('default')).resolves.toBe(false);
    });

    it('rejects an empty reference rather than writing under a bare "hf:" key', async () => {
      const secrets = new SecretsStore();
      await expect(secrets.getHfToken('')).rejects.toThrow(/keyRef is required/);
      await expect(secrets.setHfToken(' ', 'v')).rejects.toThrow(/keyRef is required/);
      await expect(secrets.deleteHfToken('')).rejects.toThrow(/keyRef is required/);
      expect(store.size).toBe(0);
    });
  });
});

describe('SecretsStore with the real keytar package', () => {
  /**
   * Node loads `secrets.ts` and keytar here, not Vitest, because only Node
   * decides which names an import of a CommonJS package offers. Only keytar's
   * native part is replaced, so the computer's keychain is never touched.
   * Node runs `secrets.ts` as it is, so this also fails if that file imports
   * another source file by its `.js` name.
   */
  const script = `
    import Module from 'node:module';
    const kept = new Map();
    const native = {
      getPassword: async (service, account) => kept.get(service + ':' + account) ?? null,
      setPassword: async (service, account, password) => {
        kept.set(service + ':' + account, password);
      },
      deletePassword: async (service, account) => kept.delete(service + ':' + account),
    };
    const load = Module._load;
    Module._load = (request, ...rest) =>
      request.endsWith('keytar.node') ? native : load(request, ...rest);

    const { SecretsStore } = await import(process.argv[1]);
    const secrets = new SecretsStore();
    await secrets.setApiKey('openai', 'a-key');
    const saved = await secrets.getApiKey('openai');
    const deleted = await secrets.deleteApiKey('openai');
    console.log(JSON.stringify({ saved, deleted, after: await secrets.getApiKey('openai') }));
  `;

  it('saves, reads, and deletes a key', () => {
    const run = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--no-warnings',
        '--input-type=module',
        '--eval',
        script,
        new URL('./secrets.ts', import.meta.url).href,
      ],
      { encoding: 'utf8' },
    );

    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({ saved: 'a-key', deleted: true, after: null });
  });
});
