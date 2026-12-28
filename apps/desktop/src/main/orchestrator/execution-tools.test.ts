import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';

import { CEO_ROLE_ID, SAFE_LEVEL_GRANTS } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAuthorityResolverService } from '../services/authority-resolver-service.js';
import type { ToolAccess } from '../services/tool-permissions.js';

import { type ExecutionToolDeps, buildExecutionTools } from './execution-tools.js';

let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'teamx-execution-tools-'));
});

afterEach(async () => {
  // Windows occasionally returns ENOTEMPTY on rmdir under load — retry once
  // with `maxRetries` (Node fs/promises supports this since 16.x) before
  // surfacing the failure. The recursive cap test creates 200+ files and
  // hits this flake reproducibly.
  await rm(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function access(rules: Partial<ToolAccess> = {}): ToolAccess {
  return { allowed: [], denied: [], isPathAllowed: () => true, isLocalOnly: () => false, ...rules };
}

function buildTools(rules: Partial<ToolAccess> = {}, overrides: Partial<ExecutionToolDeps> = {}) {
  return buildExecutionTools(
    {
      userDataDir: join(tempDir, 'user-data'),
      companySlug: 'strategia-x',
      companyId: 'co-1',
      employeeId: 'emp-iris',
      workspaceRoot: tempDir,
      ...overrides,
    },
    access(rules),
  );
}

type Execute = (args: unknown, options?: { abortSignal?: AbortSignal }) => Promise<unknown>;

/** Runs one tool the way the AI SDK does, or fails when it is not offered. */
function use(
  tools: ReturnType<typeof buildTools>,
  name: string,
  args: unknown,
  signal?: AbortSignal,
) {
  const tool = tools.find((entry) => entry.name === name);
  if (!tool) throw new Error(`${name} is not offered`);
  return (tool.execute as Execute)(args, { abortSignal: signal });
}

function buildFilesystemTool() {
  return { execute: (args: unknown) => use(buildTools(), 'filesystem', args) };
}

function buildCreateDocumentTool(overrides: Partial<ExecutionToolDeps> = {}) {
  return { execute: (args: unknown) => use(buildTools({}, overrides), 'create_document', args) };
}

function listZipEntries(buffer: Buffer): string[] {
  let endOfCentralDirectory = -1;
  for (let i = buffer.length - 22; i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      endOfCentralDirectory = i;
      break;
    }
  }
  if (endOfCentralDirectory < 0) {
    throw new Error('ZIP end of central directory not found');
  }

  const entryCount = buffer.readUInt16LE(endOfCentralDirectory + 10);
  let offset = buffer.readUInt32LE(endOfCentralDirectory + 16);
  const entries: string[] = [];
  for (let i = 0; i < entryCount; i += 1) {
    expect(buffer.readUInt32LE(offset)).toBe(0x02014b50);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const nameStart = offset + 46;
    entries.push(buffer.subarray(nameStart, nameStart + nameLength).toString('utf-8'));
    offset = nameStart + nameLength + extraLength + commentLength;
  }
  return entries;
}

const outsideTheWorkspace = {
  success: false,
  error: expect.stringContaining('Path traversal blocked'),
};

describe('execution tools', () => {
  it('uses a configured workspace root for filesystem reads', async () => {
    await writeFile(join(tempDir, 'README.md'), 'Strategia workspace', 'utf-8');

    const result = await buildFilesystemTool().execute({
      operation: 'read',
      path: 'README.md',
    });

    expect(result).toEqual({
      success: true,
      content: 'Strategia workspace',
    });
  });

  it('keeps configured workspace access bounded to that root', async () => {
    await expect(
      buildFilesystemTool().execute({
        operation: 'read',
        path: '../outside.txt',
      }),
    ).resolves.toMatchObject(outsideTheWorkspace);
  });

  it('deletes an empty folder but never one that holds something', async () => {
    await mkdir(join(tempDir, 'empty'));
    await mkdir(join(tempDir, 'full'));
    await writeFile(join(tempDir, 'full', 'notes.md'), 'keep');
    const { execute } = buildFilesystemTool();

    await expect(execute({ operation: 'delete', path: 'empty' })).resolves.toEqual({
      success: true,
      path: 'empty',
    });
    await expect(execute({ operation: 'delete', path: 'full' })).resolves.toMatchObject({
      success: false,
    });
    expect(await readFile(join(tempDir, 'full', 'notes.md'), 'utf-8')).toBe('keep');
  });

  it('skips dependency and build directories during recursive filesystem searches', async () => {
    await mkdir(join(tempDir, 'src'), { recursive: true });
    await mkdir(join(tempDir, 'node_modules', 'slow-package'), { recursive: true });
    await mkdir(join(tempDir, '.git', 'objects'), { recursive: true });
    await mkdir(join(tempDir, 'release'), { recursive: true });
    await writeFile(join(tempDir, 'src', 'target.ts'), 'export {};', 'utf-8');
    await writeFile(join(tempDir, 'node_modules', 'slow-package', 'target.ts'), 'ignored', 'utf-8');
    await writeFile(join(tempDir, '.git', 'objects', 'target.ts'), 'ignored', 'utf-8');
    await writeFile(join(tempDir, 'release', 'target.ts'), 'ignored', 'utf-8');

    const result = (await buildFilesystemTool().execute({
      operation: 'search',
      path: '.',
      pattern: '*.ts',
    })) as { matches: string[]; truncated: boolean; ignoredDirectories: string[] };

    expect(result.truncated).toBe(false);
    expect(result.matches).toEqual([join('src', 'target.ts')]);
    expect(result.ignoredDirectories).toEqual(expect.arrayContaining(['node_modules', '.git']));
  });

  it('caps recursive filesystem search results so broad workspace scans stay bounded', async () => {
    await mkdir(join(tempDir, 'src'), { recursive: true });
    // Parallel writes — sequential awaits hit Windows fs latency hard and
    // overran the default 5 s timeout. 205 fixture files in parallel
    // complete in well under a second on every supported platform.
    await Promise.all(
      Array.from({ length: 205 }, (_, i) =>
        writeFile(join(tempDir, 'src', `file-${i}.ts`), 'export {};', 'utf-8'),
      ),
    );

    const result = (await buildFilesystemTool().execute({
      operation: 'search',
      path: '.',
      pattern: '*.ts',
    })) as { matches: string[]; truncated: boolean; maxResults: number };

    expect(result.maxResults).toBe(200);
    expect(result.matches).toHaveLength(200);
    expect(result.truncated).toBe(true);
  }, 15_000); // Defensive bump for slow CI sandboxes; healthy paths run in <1 s.

  it('creates markdown deliverables and stores them in the vault when wired', async () => {
    const vault = {
      store: vi.fn(async () => 'file-1'),
    };

    const result = (await buildCreateDocumentTool({ vault }).execute({
      path: 'deliverables/status.md',
      format: 'md',
      title: 'Status',
      content: 'Iris created this update.',
      tags: ['status'],
    })) as {
      success: boolean;
      path: string;
      format: string;
      vaultFileId: string | null;
      storedInVault: boolean;
    };

    expect(await readFile(join(tempDir, 'deliverables', 'status.md'), 'utf-8')).toBe(
      '# Status\n\nIris created this update.',
    );
    expect(vault.store).toHaveBeenCalledWith(
      'co-1',
      join(tempDir, 'deliverables', 'status.md'),
      'emp-iris',
      ['agent-created', 'status'],
      'employee',
    );
    expect(result).toMatchObject({
      success: true,
      path: join('deliverables', 'status.md'),
      format: 'md',
      vaultFileId: 'file-1',
      storedInVault: true,
    });
  });

  it('creates valid Office Open XML containers for docx, xlsx, and pptx deliverables', async () => {
    const tool = buildCreateDocumentTool();

    await tool.execute({
      path: 'brief.docx',
      title: 'Brief',
      content: 'One\nTwo',
    });
    await tool.execute({
      path: 'metrics.xlsx',
      rows: [
        ['Metric', 'Value'],
        ['Tickets', 4],
      ],
    });
    await tool.execute({
      path: 'deck.pptx',
      title: 'Deck',
      slides: [{ title: 'Launch', bullets: ['Plan', 'Risks'] }],
    });

    expect(listZipEntries(await readFile(join(tempDir, 'brief.docx')))).toEqual(
      expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']),
    );
    expect(listZipEntries(await readFile(join(tempDir, 'metrics.xlsx')))).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        'xl/workbook.xml',
        'xl/worksheets/sheet1.xml',
      ]),
    );
    expect(listZipEntries(await readFile(join(tempDir, 'deck.pptx')))).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        'ppt/presentation.xml',
        'ppt/slides/slide1.xml',
      ]),
    );
  });

  it('normalizes legacy Office extension requests to modern Office files', async () => {
    const result = (await buildCreateDocumentTool().execute({
      path: 'proposal.doc',
      format: 'doc',
      title: 'Proposal',
      content: 'Modern document body.',
    })) as { success: boolean; path: string; format: string };

    expect(result).toMatchObject({
      success: true,
      path: 'proposal.docx',
      format: 'docx',
    });
    expect(listZipEntries(await readFile(join(tempDir, 'proposal.docx')))).toContain(
      'word/document.xml',
    );
  });

  it('keeps document creation bounded to the configured workspace root', async () => {
    await expect(
      buildCreateDocumentTool().execute({
        path: '../outside.docx',
        content: 'escape',
      }),
    ).resolves.toMatchObject(outsideTheWorkspace);
  });
});

describe('the workspace boundary', () => {
  const readFrom = (path: string) => use(buildTools(), 'filesystem', { operation: 'read', path });

  it.runIf(process.platform === 'win32')('covers other drives and network shares', async () => {
    const drive = parse(tempDir).root.toLowerCase().startsWith('q') ? 'R' : 'Q';
    await expect(readFrom(`${drive}:\\secrets\\key.txt`)).resolves.toMatchObject(
      outsideTheWorkspace,
    );
    await expect(readFrom('\\\\server\\share\\key.txt')).resolves.toMatchObject(
      outsideTheWorkspace,
    );
  });

  it('allows a name that merely starts with two dots', async () => {
    await writeFile(join(tempDir, '..notes.md'), 'inside');
    await expect(readFrom('..notes.md')).resolves.toEqual({ success: true, content: 'inside' });
  });

  it('holds when a link inside the workspace leads out of it', async () => {
    const workspaceRoot = join(tempDir, 'workspace');
    const outside = join(tempDir, 'outside');
    await mkdir(workspaceRoot);
    await mkdir(outside);
    await writeFile(join(outside, 'key.txt'), 'secret');
    await symlink(outside, join(workspaceRoot, 'link'), 'junction');
    const tools = buildTools({}, { workspaceRoot });

    for (const args of [
      { operation: 'read', path: 'link/key.txt' },
      { operation: 'list', path: 'link' },
      { operation: 'write', path: 'link/new/planted.txt', content: 'x' },
    ]) {
      await expect(use(tools, 'filesystem', args)).resolves.toMatchObject(outsideTheWorkspace);
    }
    await expect(use(tools, 'shell', { command: 'node', cwd: 'link' })).resolves.toMatchObject(
      outsideTheWorkspace,
    );
  });
});

describe('the rules an employee works under', () => {
  const names = (rules: Partial<ToolAccess>) => buildTools(rules).map((tool) => tool.name);

  it('offers every tool when there are none', () => {
    expect(names({})).toEqual(['filesystem', 'create_document', 'shell', 'git', 'browse']);
  });

  it('does not offer what the rules refuse', () => {
    expect(names({ denied: ['shell', 'filesystem_write'] })).toEqual(['filesystem', 'browse']);
    expect(names({ denied: ['network'] })).not.toContain('browse');
    expect(names({ allowed: ['filesystem.read'] })).toEqual(['filesystem']);
    expect(names({ allowed: ['browse'], denied: ['shell'] })).toEqual(['browse']);
    expect(names({ allowed: ['git'] })).toEqual(['git']);
  });

  it('refuses a write by someone who may only read', async () => {
    await writeFile(join(tempDir, 'plan.md'), 'v1');
    const tools = buildTools({ allowed: ['filesystem.read'] });

    await expect(
      use(tools, 'filesystem', { operation: 'read', path: 'plan.md' }),
    ).resolves.toMatchObject({ success: true });
    for (const args of [
      { operation: 'write', path: 'plan.md', content: 'v2' },
      { operation: 'delete', path: 'plan.md' },
    ]) {
      await expect(use(tools, 'filesystem', args)).resolves.toMatchObject({
        success: false,
        // The level of the workspace can be the reason as well as the role, so it blames neither.
        error:
          'This employee is not allowed to write files. A person can allow it in Settings, Extensions, unless the role forbids it.',
      });
    }
    expect(await readFile(join(tempDir, 'plan.md'), 'utf-8')).toBe('v1');
  });

  describe('on the Safe level', () => {
    function onSafe(roleId: string, toolsAllowed: string[]): Partial<ToolAccess> {
      const { toolsAllowed: allowed, toolsDenied: denied } = createAuthorityResolverService({
        employeesRepo: {
          getById: (id) => ({
            id,
            companyId: 'co-1',
            roleId,
            toolsAllowedJson: JSON.stringify(toolsAllowed),
            toolsDeniedJson: '[]',
          }),
        },
        authorityRepo: {
          listForEmployee: () =>
            SAFE_LEVEL_GRANTS.map((grant) => ({
              ...grant,
              id: grant.resourceId,
              scopeKind: 'company' as const,
              scopeId: 'co-1',
              permission: 'allow' as const,
              metadataJson: null,
              createdAt: 1,
              updatedAt: 1,
            })),
        },
      }).resolveEmployee('co-1', 'emp-iris');
      return { allowed, denied };
    }

    // The words of the level: "May read Documents. No shell, no writing."
    it('offers only the file tool, and that does not write', async () => {
      const rules = onSafe('frontend-engineer', []);
      expect(names(rules)).toEqual(['filesystem']);
      await expect(
        use(buildTools(rules), 'filesystem', { operation: 'write', path: 'a.md', content: 'x' }),
      ).resolves.toMatchObject({
        success: false,
        error: expect.stringContaining('not allowed'),
      });
    });

    it('leaves web pages to the CEO, whose role allows them', () => {
      expect(names(onSafe(CEO_ROLE_ID, ['browse', 'context7']))).toEqual(['filesystem', 'browse']);
    });
  });

  it('neither offers nor runs browse under Local Only', async () => {
    expect(names({ isLocalOnly: () => true })).not.toContain('browse');

    let localOnly = false;
    const tools = buildTools({ isLocalOnly: () => localOnly });
    localOnly = true;
    await expect(use(tools, 'browse', { url: 'https://example.com/' })).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining('Local Only'),
    });
  });
});

describe('the folders an employee is limited to', () => {
  const outsideTheLimits = {
    success: false,
    error: expect.stringContaining('outside the folders'),
  };

  it('cover a working directory someone configured', async () => {
    const isPathAllowed = vi.fn((path: string) => !path.includes('off-limits'));
    const tools = buildTools({ isPathAllowed });
    await mkdir(join(tempDir, 'off-limits'));

    await expect(use(tools, 'filesystem', { operation: 'list', path: '.' })).resolves.toMatchObject(
      { success: true },
    );
    expect(isPathAllowed).toHaveBeenCalledWith(tempDir);

    for (const [name, args] of [
      ['filesystem', { operation: 'list', path: 'off-limits' }],
      ['create_document', { path: 'off-limits/a.md', content: 'x' }],
      ['shell', { command: 'node', args: ['--version'], cwd: 'off-limits' }],
      ['git', { subcommand: 'status', cwd: 'off-limits' }],
    ] as const) {
      await expect(use(tools, name, args)).resolves.toMatchObject(outsideTheLimits);
    }
  });

  it('cover what a link inside the workspace points to', async () => {
    await mkdir(join(tempDir, 'off-limits'));
    await symlink(join(tempDir, 'off-limits'), join(tempDir, 'link'), 'junction');
    const tools = buildTools({ isPathAllowed: (path) => !path.includes('off-limits') });

    await expect(
      use(tools, 'filesystem', { operation: 'list', path: 'link' }),
    ).resolves.toMatchObject(outsideTheLimits);
  });

  it('leave the private folder Team-X made for the employee alone', async () => {
    const tools = buildTools({ isPathAllowed: () => false }, { workspaceRoot: null });

    await expect(
      use(tools, 'create_document', { path: 'report.md', content: 'x' }),
    ).resolves.toMatchObject({ success: true });
  });

  it('do not stop at a private folder that is really somewhere else', async () => {
    const documents = join(tempDir, 'documents');
    await mkdir(documents);
    const runtime = join(
      tempDir,
      'user-data/companies/strategia-x/runtimes/emp-iris/teamx-internal',
    );
    await mkdir(runtime, { recursive: true });
    await symlink(documents, join(runtime, 'workspace'), 'junction');
    const tools = buildTools({ isPathAllowed: () => false }, { workspaceRoot: null });

    await expect(use(tools, 'filesystem', { operation: 'list', path: '.' })).resolves.toMatchObject(
      outsideTheLimits,
    );
  });
});

describe('running commands', () => {
  const node = (script: string, extra: Record<string, unknown> = {}) => ({
    command: process.execPath,
    args: ['-e', script],
    ...extra,
  });

  it('returns what the command printed and how it ended', async () => {
    await expect(
      use(buildTools(), 'shell', node("console.log('out'); console.error('err'); process.exit(3)")),
    ).resolves.toEqual({
      success: false,
      stdout: 'out\n',
      stderr: 'err\n',
      exitCode: 3,
      error: 'The command exited with code 3',
    });
  });

  it('says so when a command cannot be started', async () => {
    await expect(
      use(buildTools(), 'shell', { command: 'no-such-command-here' }),
    ).resolves.toMatchObject({ success: false, error: expect.stringContaining('ENOENT') });
  });

  it.runIf(process.platform === 'win32')(
    'starts a batch file such as npm, and passes its arguments on unread',
    async () => {
      await writeFile(join(tempDir, 'tool.cmd'), '@node "%~dp0print.js" %*\r\n');
      await writeFile(
        join(tempDir, 'print.js'),
        'console.log(JSON.stringify(process.argv.slice(2)))',
      );
      const args = ['two words', '%PATH%', 'a&echo injected', '"quoted"'];

      const result = await use(buildTools(), 'shell', { command: 'tool', args });

      expect(result).toMatchObject({ success: true, stdout: `${JSON.stringify(args)}\n` });
    },
  );

  it('keeps the keys in the environment of the app from the command', async () => {
    vi.stubEnv('SECRET_API_KEY', 'sk-live');
    try {
      const result = await use(
        buildTools(),
        'shell',
        node("console.log(process.env.SECRET_API_KEY ?? 'none', Boolean(process.env.PATH))"),
      );
      expect(result).toMatchObject({ success: true, stdout: 'none true\n' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('ends a command that takes longer than it may', async () => {
    const result = await use(
      buildTools(),
      'shell',
      node("console.log('started'); setInterval(() => {}, 1000)", { timeoutMs: 1_500 }),
    );
    expect(result).toMatchObject({
      success: false,
      stdout: 'started\n',
      error: expect.stringContaining('took longer than'),
    });
  });

  it('ends a command, and what it started, when the run is stopped', async () => {
    const run = new AbortController();
    const pidFile = join(tempDir, 'pid').replaceAll('\\', '/');
    const child = `require('fs').writeFileSync('${pidFile}', String(process.pid)); setInterval(() => {}, 1000)`;
    const running = use(
      buildTools(),
      'shell',
      node(
        `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' })`,
      ),
      run.signal,
    );
    const pid = await vi.waitFor(async () => {
      const written = Number(await readFile(pidFile, 'utf-8'));
      if (!written) throw new Error('not started yet');
      return written;
    }, 5_000);

    run.abort();

    await expect(running).resolves.toMatchObject({ success: false, error: 'The run was stopped.' });
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 5_000);
  }, 15_000);

  it('does not start a command for a run that has already been stopped', async () => {
    const marker = join(tempDir, 'marker').replaceAll('\\', '/');
    await expect(
      use(
        buildTools(),
        'shell',
        node(`require('fs').writeFileSync('${marker}', '')`),
        AbortSignal.abort(),
      ),
    ).resolves.toMatchObject({ success: false, error: 'The run was stopped.' });
    await expect(readFile(marker)).rejects.toThrow();
  });
});
