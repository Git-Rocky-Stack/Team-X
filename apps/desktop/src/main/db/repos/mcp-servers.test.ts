import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { companies } from '../schema.js';
import { type TestDbHandle, makeTestDb } from '../test-helpers.js';

import { createExtensionsRepo } from './extensions.js';
import { createMcpServersRepo, seedDefaultMcpServers } from './mcp-servers.js';

let ctx: TestDbHandle;
let mcpServersRepo: ReturnType<typeof createMcpServersRepo>;

beforeEach(async () => {
  ctx = await makeTestDb();
  mcpServersRepo = createMcpServersRepo(ctx.db);
  ctx.db
    .insert(companies)
    .values({
      id: 'company-1',
      name: 'Alpha',
      slug: 'alpha',
      createdAt: 1,
      settingsJson: '{}',
      icon: null,
      theme: 'dark',
      status: 'running',
    })
    .run();
});

afterEach(() => ctx.close());

describe('mcp servers repo', () => {
  it('lists company runtime rows plus enabled global rows, but excludes disabled templates', () => {
    const workspaceServerId = mcpServersRepo.create({
      companyId: 'company-1',
      name: 'Workspace MCP',
      transport: 'stdio',
      configJson: JSON.stringify({ command: 'workspace-mcp' }),
      enabled: true,
    });
    const disabledTemplateId = mcpServersRepo.create({
      companyId: null,
      name: 'Disabled Template',
      transport: 'stdio',
      configJson: JSON.stringify({ command: 'disabled-template' }),
      enabled: true,
    });
    mcpServersRepo.updateEnabled(disabledTemplateId, false);
    const enabledGlobalId = mcpServersRepo.create({
      companyId: null,
      name: 'Enabled Global',
      transport: 'sse',
      configJson: JSON.stringify({ url: 'https://example.com/sse' }),
      enabled: true,
    });

    const rows = mcpServersRepo.listRuntimeByCompany('company-1');

    expect(rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([workspaceServerId, enabledGlobalId]),
    );
    expect(rows.some((row) => row.id === disabledTemplateId)).toBe(false);
  });

  it('seeds only missing built-in templates instead of requiring an empty table', () => {
    mcpServersRepo.create({
      companyId: 'company-1',
      name: 'Workspace MCP',
      transport: 'stdio',
      configJson: JSON.stringify({ command: 'workspace-mcp' }),
      enabled: true,
    });

    expect(seedDefaultMcpServers(ctx.db)).toBe(1);
    expect(seedDefaultMcpServers(ctx.db)).toBe(0);

    const [template, ...rest] = mcpServersRepo.listTemplates();
    expect(rest).toEqual([]);
    expect(template).toMatchObject({ name: 'Context7', transport: 'sse', enabled: false });
  });

  it('offers only templates that need no program from the PATH of the person', () => {
    seedDefaultMcpServers(ctx.db);
    for (const { transport, configJson } of mcpServersRepo.listTemplates()) {
      expect(transport).toBe('sse');
      expect(new URL(JSON.parse(configJson).url).protocol).toBe('https:');
    }
  });

  describe('templates from earlier versions, which could never start', () => {
    const npx = (pkg: string) => JSON.stringify({ command: 'npx', args: ['-y', pkg] });
    const context7 = npx('@upstash/context7-mcp@latest');

    function add(name: string, configJson: string, input: { companyId?: string; on?: boolean }) {
      const id = mcpServersRepo.create({
        companyId: input.companyId ?? null,
        name,
        transport: 'stdio',
        configJson,
        enabled: true,
      });
      mcpServersRepo.updateEnabled(id, input.on ?? false);
      return id;
    }

    it('are replaced or removed, together with their entry in the list of extensions', () => {
      const oldContext7 = add('Context7', context7, {});
      const oldSupabase = add('Supabase', npx('supabase-mcp-server@latest'), {});
      createExtensionsRepo(ctx.db).create({
        companyId: null,
        kind: 'mcp',
        name: 'Supabase',
        slug: 'mcp-supabase',
        sourceKind: 'template',
        sourceRef: 'npx -y supabase-mcp-server@latest',
        manifestJson: null,
        requestedCapabilitiesJson: '[]',
        requestedPathsJson: '[]',
        enabled: false,
        trustState: 'pending-review',
        runtimeRefId: oldSupabase,
      });

      seedDefaultMcpServers(ctx.db);

      expect(mcpServersRepo.getById(oldContext7)).toBeNull();
      expect(mcpServersRepo.getById(oldSupabase)).toBeNull();
      expect(createExtensionsRepo(ctx.db).findByRuntimeRefId(oldSupabase)).toBeNull();
      expect(mcpServersRepo.listTemplates().map((row) => row.name)).toEqual(['Context7']);
    });

    it('stay when someone changed them, switched them on or added them to a workspace', () => {
      const kept = [
        add('Context7', JSON.stringify({ command: 'C:\\tools\\context7.exe' }), {}),
        add('Supabase', npx('supabase-mcp-server@latest'), { on: true }),
        add('Context7', context7, { companyId: 'company-1' }),
      ];

      expect(seedDefaultMcpServers(ctx.db)).toBe(0);

      expect(mcpServersRepo.list().map((row) => row.id)).toEqual(expect.arrayContaining(kept));
    });
  });
});
