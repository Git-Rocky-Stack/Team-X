/**
 * Decides whether an employee may use a tool.
 *
 * Permissions are written for people: a role denies `shell`, a workspace allows
 * `filesystem.read` or a whole server. Tools arrive with whatever name their
 * server gave them. This is the one place that joins the two, so what the model
 * is offered and what the host lets through cannot disagree.
 */

export type ToolCapability = 'filesystem.read' | 'filesystem.write' | 'shell';

export interface ToolRef {
  toolName: string;
  /** The name of the server that offers it, e.g. "Context7". */
  serverName?: string;
}

export interface ToolRules {
  /** Empty means no limit. */
  allowed: readonly string[];
  denied: readonly string[];
}

export type ToolRefusal = 'explicit-deny' | 'not-allowlisted';

const SHELL_WORDS = new Set([
  'bash',
  'cmd',
  'command',
  'commands',
  'exec',
  'execute',
  'powershell',
  'shell',
  'terminal',
]);
const FILE_WORDS = new Set([
  'dir',
  'directories',
  'directory',
  'file',
  'files',
  'filesystem',
  'folder',
  'folders',
  'mkdir',
  'rmdir',
]);
/** A name with one of these changes files even when it also reads: `search_and_replace_in_file`. */
const WRITE_WORDS = new Set([
  'append',
  'copy',
  'create',
  'delete',
  'edit',
  'move',
  'patch',
  'remove',
  'rename',
  'replace',
  'update',
  'write',
]);
const READ_WORDS = new Set([
  'check',
  'find',
  'get',
  'info',
  'list',
  'open',
  'read',
  'search',
  'stat',
  'tree',
  'view',
]);
const PATH_KEY = /^(?:cwd|root|source|destination|dir|directory|folder|(?:\w*(?:path|file)s?))$/i;

/** `readTextFile`, `read_text_file` and `fs.read-text-file` are the same words. */
function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * What a tool does to this machine, going by its name, or null when nothing in
 * the name says it does anything. A file tool that is not plainly a read counts
 * as a write, so a denial errs on the side of refusing.
 */
export function capabilityOf(toolName: string): ToolCapability | null {
  const parts = words(toolName);
  if (parts.some((word) => FILE_WORDS.has(word))) {
    const onlyReads =
      parts.some((word) => READ_WORDS.has(word)) && !parts.some((word) => WRITE_WORDS.has(word));
    return onlyReads ? 'filesystem.read' : 'filesystem.write';
  }
  return parts.some((word) => SHELL_WORDS.has(word)) ? 'shell' : null;
}

function matches(rule: string, { toolName, serverName }: ToolRef): boolean {
  if (rule === '*' || rule === toolName) return true;
  const spoken = words(rule).join(' ');
  if (serverName !== undefined && spoken === words(serverName).join(' ')) return true;
  const capability = capabilityOf(toolName);
  return capability !== null && spoken === words(capability).join(' ');
}

/** Why the rules refuse this tool, or null when they allow it. A denial always wins. */
export function toolRefusal(tool: ToolRef, { allowed, denied }: ToolRules): ToolRefusal | null {
  if (denied.some((rule) => matches(rule, tool))) return 'explicit-deny';
  if (allowed.length > 0 && !allowed.some((rule) => matches(rule, tool))) return 'not-allowlisted';
  return null;
}

/** The places on disk a call would touch: only for file and shell tools. */
export function pathArguments(toolName: string, args: Record<string, unknown>): string[] {
  if (capabilityOf(toolName) === null) return [];
  return Object.entries(args)
    .filter(([key]) => PATH_KEY.test(key))
    .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
}
