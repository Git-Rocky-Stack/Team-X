import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
  type CreateDocumentArgs,
  OFFICE_DOCUMENT_FORMATS,
  buildDocumentBuffer,
  normalizeDocumentFormat,
  normalizeDocumentPath,
} from './document-builder.js';
import { type ExecutionTool, errorText } from './execution-tool.js';
import type { Workspace } from './workspace.js';

export interface DocumentVault {
  store(
    companyId: string,
    sourcePath: string,
    uploadedBy: string,
    tags?: string[],
    uploadedByKind?: 'user' | 'employee' | 'system',
  ): Promise<string>;
}

export interface CreateDocumentDeps {
  openWorkspace: () => Promise<Workspace>;
  companyId?: string;
  employeeId: string;
  vault?: DocumentVault;
}

export function buildCreateDocumentTool(
  deps: CreateDocumentDeps,
): ExecutionTool<CreateDocumentArgs> {
  return {
    name: 'create_document',
    description:
      'Create a durable deliverable file in your workspace. Supports txt, md, csv, json, html, docx, xlsx, and pptx. ' +
      'Legacy doc/xls/ppt requests are normalized to docx/xlsx/pptx. When vault storage is available, the file is also added to Files and Artifacts.',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Relative output path within your workspace. Extension is added or normalized to match the selected format.',
        },
        format: {
          type: 'string',
          enum: [
            'txt',
            'md',
            'markdown',
            'csv',
            'json',
            'html',
            'doc',
            'docx',
            'xls',
            'xlsx',
            'ppt',
            'pptx',
          ],
          description: 'Output format. Defaults to the path extension, or markdown when omitted.',
        },
        title: {
          type: 'string',
          description: 'Optional document title.',
        },
        content: {
          type: 'string',
          description: 'Primary document content.',
        },
        rows: {
          type: 'array',
          items: {
            type: 'array',
            items: { type: ['string', 'number', 'boolean', 'null'] },
          },
          description: 'Spreadsheet rows for csv/xlsx outputs.',
        },
        slides: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              body: { type: 'string' },
              bullets: { type: 'array', items: { type: 'string' } },
            },
          },
          description: 'Slides for pptx outputs.',
        },
        storeInVault: {
          type: 'boolean',
          description:
            'Whether to store the generated file in the company vault. Defaults to true.',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional vault tags. The agent-created tag is always added.',
        },
      },
      required: ['path'],
    },
    capabilities: ['filesystem.write'],
    capabilityFor: () => 'filesystem.write',
    async execute(args) {
      if (typeof args.path !== 'string' || args.path.trim().length === 0) {
        return { success: false, error: 'Missing "path" for document creation.' };
      }

      const format = normalizeDocumentFormat(args.format, args.path);
      const outputPath = normalizeDocumentPath(args.path.trim(), format);
      const workspace = await deps.openWorkspace();
      const { safePath, relativePath } = await workspace.open(outputPath);
      const bytes = buildDocumentBuffer(format, args);

      await mkdir(dirname(safePath), { recursive: true });
      await writeFile(safePath, bytes);
      const { size } = await stat(safePath);
      const { vaultFileId, vaultError } = await storeInVault(deps, args, safePath);
      const kind = OFFICE_DOCUMENT_FORMATS.has(format) ? 'document' : 'file';
      return {
        success: true,
        path: relativePath,
        format,
        bytes: size,
        storedInVault: vaultFileId !== null,
        vaultFileId,
        vaultError,
        message: `Created ${format.toUpperCase()} ${kind} at ${relativePath}.`,
      };
    },
  };
}

async function storeInVault(
  { vault, companyId, employeeId }: CreateDocumentDeps,
  args: CreateDocumentArgs,
  path: string,
): Promise<{ vaultFileId: string | null; vaultError: string | null }> {
  if (!vault || !companyId || args.storeInVault === false) {
    return { vaultFileId: null, vaultError: null };
  }
  try {
    const vaultFileId = await vault.store(
      companyId,
      path,
      employeeId,
      uniqueTags(args.tags),
      'employee',
    );
    return { vaultFileId, vaultError: null };
  } catch (err) {
    return { vaultFileId: null, vaultError: errorText(err) };
  }
}

function uniqueTags(input: string[] | undefined): string[] {
  const tags = ['agent-created', ...(input ?? [])]
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
  return [...new Set(tags)];
}
