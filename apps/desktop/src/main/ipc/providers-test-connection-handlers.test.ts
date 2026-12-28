/** `providers.testConnection`: what is checked first, and who is asked. */
import type { ProviderConfig } from '@team-x/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

const ANTHROPIC = {
  id: 'anthropic',
  name: 'Anthropic',
  kind: 'anthropic',
  privacyTier: 'proprietary-cloud',
  enabled: true,
} as ProviderConfig;

function setup(provider: ProviderConfig | null, isConfigured = true) {
  const probeProvider = vi.fn(async () => ({ ok: true, detail: 'claude-haiku-4-5 answered' }));
  const handlers = createIpcHandlers({
    providersService: { get: () => provider, isConfigured: async () => isConfigured },
    probeProvider,
  } as unknown as IpcHandlerDeps);
  return {
    probeProvider,
    test: () => handlers.providersTestConnection({ providerId: provider?.id ?? 'gone' }),
  };
}

describe('providers.testConnection', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks a cloud provider for an answer, and returns what it said', async () => {
    const { probeProvider, test } = setup(ANTHROPIC);
    await expect(test()).resolves.toEqual({ ok: true, detail: 'claude-haiku-4-5 answered' });
    expect(probeProvider).toHaveBeenCalledWith('anthropic');
  });

  it.each([
    ['a provider that was removed', null, true, /no longer exists/],
    ['one that is switched off', { ...ANTHROPIC, enabled: false }, false, /turn this provider on/i],
    ['one without a key', ANTHROPIC, false, /save an api key/i],
  ])('does not contact %s', async (_case, provider, isConfigured, reason) => {
    const { probeProvider, test } = setup(provider, isConfigured);
    await expect(test()).resolves.toEqual({ ok: false, error: expect.stringMatching(reason) });
    expect(probeProvider).not.toHaveBeenCalled();
  });

  it.each([undefined, ''])(
    'looks for Ollama on this computer when its address is %j',
    async (at) => {
      const fetch = vi.fn(async () => Response.json({ models: [] }));
      vi.stubGlobal('fetch', fetch);
      const { test } = setup({ ...ANTHROPIC, kind: 'ollama', baseUrl: at });
      await expect(test()).resolves.toMatchObject({ ok: true });
      expect(fetch).toHaveBeenCalledWith('http://localhost:11434/api/tags', { method: 'GET' });
    },
  );

  it('reads the model list of Ollama instead of loading a model', async () => {
    const fetch = vi.fn(async () => Response.json({ models: [{ name: 'llama3.1:8b' }] }));
    vi.stubGlobal('fetch', fetch);
    const { probeProvider, test } = setup({
      ...ANTHROPIC,
      id: 'ollama-local',
      kind: 'ollama',
      baseUrl: 'http://localhost:11434/api',
    });
    await expect(test()).resolves.toEqual({ ok: true, detail: '1 model(s) available' });
    expect(fetch).toHaveBeenCalledWith('http://localhost:11434/api/tags', { method: 'GET' });
    expect(probeProvider).not.toHaveBeenCalled();
  });
});
