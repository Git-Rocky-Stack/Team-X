/** What `mcp.addServer`, `providers.add` and `providers.update` store, and what they refuse. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

describe('server and provider arguments', () => {
  const createServer = vi.fn(() => 'server-1');
  const add = vi.fn(() => ({ id: 'provider-1' }));
  const update = vi.fn();
  const setApiKey = vi.fn(async () => undefined);
  const api = createIpcHandlers({
    mcpServersRepo: { create: createServer, getById: () => null },
    providersService: { add, update },
    secretsStore: { setApiKey },
    settingsRepo: { getExtensions: () => ({ autonomyMode: 'balanced' }) },
    bus: { emit: vi.fn() },
  } as unknown as IpcHandlerDeps);

  beforeEach(() => vi.clearAllMocks());

  const server = {
    companyId: null,
    name: 'Files',
    transport: 'stdio',
    configJson: '{"command":"npx"}',
  };
  const provider = { name: 'Mine', kind: 'openai', privacyTier: 'proprietary-cloud', apiKey: 'k' };
  type Channel = 'mcpAddServer' | 'providersAdd' | 'providersUpdate';
  const send = (channel: Channel, request: object) =>
    (api[channel] as (req: unknown) => Promise<unknown>)(request);

  it('are stored when they are right', async () => {
    await send('mcpAddServer', { ...server, name: ' Files ' });
    expect(createServer).toHaveBeenCalledWith({ ...server, enabled: false });
    await send('providersAdd', { ...provider, configJson: '{"baseUrl":"http://x"}' });
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mine' }));
    await send('providersAdd', { ...provider, kind: 'custom-openai', privacyTier: 'local' });
    expect(add).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'custom-openai', privacyTier: 'local' }),
    );
    await send('providersUpdate', { providerId: 'p', enabled: false });
    expect(update).toHaveBeenCalledWith('p', expect.objectContaining({ enabled: false }));
  });

  it.each<[Channel, object, string]>([
    ['mcpAddServer', { name: '  ' }, 'mcp.addServer: name is required'],
    ['mcpAddServer', { name: undefined }, 'mcp.addServer: name is required'],
    ['mcpAddServer', { companyId: 7 }, 'mcp.addServer: companyId must be an id or null'],
    ['mcpAddServer', { transport: 'ftp' }, 'mcp.addServer: transport must be one of stdio, sse'],
    ['mcpAddServer', { transport: undefined }, 'mcp.addServer: transport is required'],
    ['mcpAddServer', { configJson: 'npx' }, 'mcp.addServer: configJson must be a JSON object'],
    ['mcpAddServer', { configJson: undefined }, 'mcp.addServer: configJson is required'],
    ['providersAdd', { privacyTier: 'public' }, 'providers.add: privacyTier must be one of'],
    ['providersAdd', { privacyTier: undefined }, 'providers.add: privacyTier is required'],
    ['providersAdd', { configJson: '[]' }, 'providers.add: configJson must be a JSON object'],
    [
      'providersAdd',
      { privacyTier: 'local' },
      'providers.add: Only Ollama and OpenAI-compatible providers can be Local. For a server of your own, choose OpenAI-compatible.',
    ],
    ['providersUpdate', { name: ' ' }, 'providers.update: name is required'],
    ['providersUpdate', { enabled: 'no' }, 'providers.update: enabled must be true or false'],
    ['providersUpdate', { configJson: 5 }, 'providers.update: configJson must be a JSON object'],
  ])('are refused when they are wrong: %s %j', async (channel, fields, message) => {
    const base = channel === 'mcpAddServer' ? server : { ...provider, providerId: 'p' };
    await expect(send(channel, { ...base, ...fields })).rejects.toThrow(message);
    for (const write of [createServer, add, update, setApiKey])
      expect(write).not.toHaveBeenCalled();
  });
});
