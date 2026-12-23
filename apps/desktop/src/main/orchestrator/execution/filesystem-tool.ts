import { mkdir, readFile, readdir, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import type { ExecutionTool } from './execution-tool.js';
import type { Workspace } from './workspace.js';

interface FilesystemArgs {
  operation: 'read' | 'write' | 'list' | 'delete' | 'search';
  path: string;
  content?: string;
  pattern?: string;
}

const READ_OPERATIONS: ReadonlySet<string> = new Set(['read', 'list', 'search']);
const SEARCH_MAX_RESULTS = 200;
const SEARCH_IGNORED_DIRS = new Set([
  '.cache',
  '.git',
  '.hg',
  '.next',
  '.nuxt',
  '.parcel-cache',
  '.svn',
  '.turbo',
  '.vite',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'release',
  'vendor',
]);

export function buildFilesystemTool(
  openWorkspace: () => Promise<Workspace>,
): ExecutionTool<FilesystemArgs> {
  return {
    name: 'filesystem',
    description:
      'Read, write, list, delete, or search files within your workspace. ' +
      'Operations: read (returns content), write (creates/overwrites), ' +
      'list (returns directory entries), delete (removes file or empty dir), ' +
      'search (recursive filename search by glob pattern).',
    inputSchema: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          enum: ['read', 'write', 'list', 'delete', 'search'],
          description: 'The filesystem operation to perform.',
        },
        path: {
          type: 'string',
          description: 'Relative path within your workspace.',
        },
        content: {
          type: 'string',
          description: 'Content to write (required for write operation).',
        },
        pattern: {
          type: 'string',
          description: 'Search pattern, e.g. "*.ts" or "README*" (required for search operation).',
        },
      },
      required: ['operation', 'path'],
    },
    capabilities: ['filesystem.read', 'filesystem.write'],
    capabilityFor: ({ operation }) =>
      READ_OPERATIONS.has(operation) ? 'filesystem.read' : 'filesystem.write',
    async execute(args) {
      const workspace = await openWorkspace();
      const { safePath } = await workspace.open(args.path);
      return runOperation(args, safePath, workspace.root);
    },
  };
}

async function runOperation(
  args: FilesystemArgs,
  safePath: string,
  workspaceRoot: string,
): Promise<unknown> {
  switch (args.operation) {
    case 'read':
      return { success: true, content: await readFile(safePath, 'utf-8') };
    case 'write': {
      if (args.content === undefined) {
        return { success: false, error: 'Missing "content" for write operation.' };
      }
      await mkdir(dirname(safePath), { recursive: true });
      await writeFile(safePath, args.content, 'utf-8');
      return { success: true, path: args.path };
    }
    case 'list': {
      const entries = await readdir(safePath, { withFileTypes: true });
      return {
        success: true,
        entries: entries.map((e) => ({
          name: e.name,
          type: e.isDirectory() ? 'directory' : 'file',
        })),
      };
    }
    case 'delete': {
      const isDirectory = (await stat(safePath)).isDirectory();
      await (isDirectory ? rmdir(safePath) : unlink(safePath));
      return { success: true, path: args.path };
    }
    case 'search': {
      if (!args.pattern) {
        return { success: false, error: 'Missing "pattern" for search operation.' };
      }
      const { matches, truncated } = await searchFiles(workspaceRoot, safePath, args.pattern);
      return {
        success: true,
        matches,
        truncated,
        maxResults: SEARCH_MAX_RESULTS,
        ignoredDirectories: [...SEARCH_IGNORED_DIRS],
      };
    }
    default:
      return { success: false, error: `Unknown operation: ${args.operation}` };
  }
}

interface SearchResult {
  matches: string[];
  truncated: boolean;
}

async function searchFiles(
  workspaceRoot: string,
  searchRoot: string,
  pattern: string,
): Promise<SearchResult> {
  const results: string[] = [];
  let truncated = false;

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      if (results.length >= SEARCH_MAX_RESULTS) {
        truncated = true;
        return;
      }

      const fullPath = join(directory, entry.name);
      const rel = relative(workspaceRoot, fullPath);

      if (entry.isDirectory()) {
        if (SEARCH_IGNORED_DIRS.has(entry.name)) continue;
        await visit(fullPath);
      } else if (entry.isFile() && matchGlob(entry.name, pattern)) {
        results.push(rel);
      }
    }
  }

  await visit(searchRoot);
  return { matches: results, truncated };
}

function matchGlob(filename: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^${escaped.replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  return regex.test(filename);
}
