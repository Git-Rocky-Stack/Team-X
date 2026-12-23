/**
 * The folder an employee's tools work in, and the only way for those tools to
 * turn a path the model wrote into one they may touch.
 */

import { realpath as realpathWithDrives } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

import { resolveRuntimeWorkspacePaths } from '../../services/runtime-workspace-service.js';
import type { ToolAccess } from '../../services/tool-permissions.js';

/**
 * Follows links but leaves a mapped drive as `Z:`, the way a person writes it in
 * a folder limit. The promise version turns it into its network address.
 */
const followLinks = promisify(realpathWithDrives);

export interface WorkspaceDeps {
  userDataDir: string;
  companySlug: string;
  employeeId: string;
  workspaceRoot?: string | null;
}

export interface WorkspacePath {
  safePath: string;
  relativePath: string;
}

export interface Workspace {
  root: string;
  /** Throws when the path leaves the workspace or the folders the employee may use. */
  open(requestedPath: string): Promise<WorkspacePath>;
}

export async function openWorkspace(
  deps: WorkspaceDeps,
  isPathAllowed: ToolAccess['isPathAllowed'],
): Promise<Workspace> {
  const privateRoot = resolveRuntimeWorkspacePaths({
    userDataDir: deps.userDataDir,
    companySlug: deps.companySlug,
    employeeId: deps.employeeId,
    runtimeKind: 'teamx-internal',
  }).workspace;
  const configured = deps.workspaceRoot?.trim();
  const root = configured ? resolve(configured) : privateRoot;
  await mkdir(root, { recursive: true });

  const realRoot = await realpath(root);
  // Built from the parent, so a private folder swapped for a link is not taken for the real one.
  const realPrivateRoot = join(
    await realpath(deps.userDataDir).catch(() => resolve(deps.userDataDir)),
    relative(deps.userDataDir, privateRoot),
  );

  return {
    root,
    async open(requestedPath) {
      const outside = () =>
        new Error(`Path traversal blocked: '${requestedPath}' resolves outside the workspace.`);
      const safePath = resolve(root, requestedPath);
      if (!isWithin(root, safePath)) throw outside();
      const realPath = await realpathOfNearest(safePath);
      if (!isWithin(realRoot, realPath)) throw outside();

      if (!isWithin(realPrivateRoot, realPath)) {
        const target = join(await followLinks(root), relative(realRoot, realPath));
        if (!isPathAllowed(safePath) || !isPathAllowed(target)) {
          throw new Error(
            `'${requestedPath}' is outside the folders you may use. Work in a folder you have been given, or ask for this one to be allowed.`,
          );
        }
      }
      return { safePath, relativePath: relative(root, safePath) };
    },
  };
}

function isWithin(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Where a path really leads, following links in the part of it that exists. */
async function realpathOfNearest(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (err) {
    const parent = dirname(path);
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path) throw err;
    return join(await realpathOfNearest(parent), basename(path));
  }
}
