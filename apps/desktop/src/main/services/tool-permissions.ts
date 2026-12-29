/**
 * Decides whether an employee may use a tool.
 *
 * Permissions are written for people: a role denies `shell`, a workspace allows
 * `filesystem.read` or a whole server. Tools arrive with whatever name their
 * server gave them. This is the one place that joins the two, so what the model
 * is offered and what the host lets through cannot disagree.
 */

import { fileURLToPath } from 'node:url';

export type ToolCapability = 'filesystem.read' | 'filesystem.write' | 'shell' | 'network';

export interface ToolRef {
  toolName: string;
  /** The name of the server that offers it, e.g. "Context7". */
  serverName?: string;
  /** What it does, when that is known. Otherwise its name decides. */
  capability?: ToolCapability;
}

export interface ToolRules {
  /** Empty means no limit. */
  allowed: readonly string[];
  denied: readonly string[];
}

export type ToolRefusal = 'explicit-deny' | 'not-allowlisted';

/** Everything that limits what one employee's tools may do. */
export interface ToolAccess extends ToolRules {
  /** Whether their tools may touch a path on disk. Give it a full path. */
  isPathAllowed: (path: string) => boolean | Promise<boolean>;
  /** Under Local Only nothing may leave this machine. */
  isLocalOnly: () => boolean;
}

export type ResolveToolAccess = (args: {
  employee: { id: string };
  company: { id: string };
}) => ToolAccess;

const SHELL_WORDS = new Set([
  'bash',
  'cmd',
  'command',
  'commands',
  'eval',
  'exec',
  'execute',
  'powershell',
  'pwsh',
  'python',
  'repl',
  'script',
  'scripts',
  'shell',
  'spawn',
  'subprocess',
  'terminal',
]);
/** `run_report` asks a service for something. Any other `run_` may run code here. */
const QUERY_WORDS = new Set(['queries', 'query', 'report', 'reports', 'search']);
const NETWORK_WORDS = new Set([
  'browse',
  'browser',
  'fetch',
  'http',
  'https',
  'url',
  'urls',
  'web',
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
/** The last word of an argument that holds a path. */
const PATH_WORD =
  /^(?:cwd|dest|destination|director(?:y|ies)|filenames?|roots?|source|src|target|uris?)$|(?:(?<!x)path|(?<!pro)file|dir|folder)s?$/;
/** The last word of an argument that holds text, whatever the text looks like. */
const TEXT_WORDS = new Set([
  'body',
  'code',
  'command',
  'comment',
  'content',
  'contents',
  'description',
  'message',
  'note',
  'notes',
  'pattern',
  'prompt',
  'query',
  'string',
  'text',
  'title',
]);
/** Can only be a place on this machine or on a share. */
const CLEARLY_A_PLACE = /^(?:[a-z]:[\\/]|\\\\|~(?:[\\/]|$)|\.\.?[\\/])/i;
/** Is a place when the argument is meant for one. */
const LIKE_A_PLACE = /^(?:[a-z]:|[\\/]|~(?:[\\/]|$)|\.\.?(?:[\\/]|$))/i;
const WEB_ADDRESS = /^[a-z][a-z\d+.-]+:\/\//i;

/** `readTextFile`, `read_text_file` and `fs.read-text-file` are the same words. */
function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Everything a tool does to this machine, going by its name, the main thing
 * first. Empty when nothing in the name says it does anything. A file tool that
 * is not plainly a read counts as a write, so a denial errs on the side of
 * refusing.
 */
export function capabilitiesOf(toolName: string): ToolCapability[] {
  const parts = words(toolName);
  const has = (known: ReadonlySet<string>) => parts.some((word) => known.has(word));
  const runsCode =
    has(SHELL_WORDS) ||
    (parts[0] === 'run' && !has(QUERY_WORDS)) ||
    // The thing, as in `start_process`, not the verb in `process_refund`.
    parts
      .slice(1)
      .some((word) => word === 'process' || word === 'processes');

  const found: ToolCapability[] = [];
  if (runsCode) found.push('shell');
  if (has(FILE_WORDS)) {
    found.push(has(READ_WORDS) && !has(WRITE_WORDS) ? 'filesystem.read' : 'filesystem.write');
  }
  if (has(NETWORK_WORDS)) found.push('network');
  return found;
}

/**
 * `Episodic Memory` and `episodic-memory` are the same name, in any script, however its letters are
 * stored. A picture is no part of it.
 */
const spoken = (name: string) =>
  name
    .normalize('NFC')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .join(' ');

/** Nothing is left of a name without letters and digits, and nothing is like nothing. */
function isSameName(rule: string, name: string): boolean {
  const said = spoken(rule);
  return said !== '' && said === spoken(name);
}

/**
 * The same, or the same in Latin letters and digits. Up to v3.6.0 nothing else counted. A denial that
 * stops closing something says nothing about it, so a denial stays as wide as it was.
 */
const mayBeSameName = (rule: string, name: string) =>
  isSameName(rule, name) || words(rule).join(' ') === words(name).join(' ');

function matches(
  rule: string,
  { toolName, serverName }: ToolRef,
  capabilities: readonly ToolCapability[],
  isMeant: (rule: string, name: string) => boolean,
): boolean {
  if (rule === '*' || rule === toolName || rule === serverName) return true;
  if (serverName !== undefined && isMeant(rule, serverName)) return true;
  return capabilities.some((capability) => isMeant(rule, capability));
}

/**
 * Why the rules refuse this tool, or null when they allow it. A denial always
 * wins, and covers a tool for anything it does. To be allowed, the main thing it
 * does has to be.
 */
export function toolRefusal(tool: ToolRef, { allowed, denied }: ToolRules): ToolRefusal | null {
  const capabilities = tool.capability ? [tool.capability] : capabilitiesOf(tool.toolName);
  if (denied.some((rule) => matches(rule, tool, capabilities, mayBeSameName))) {
    return 'explicit-deny';
  }
  const main = capabilities.slice(0, 1);
  if (allowed.length > 0 && !allowed.some((rule) => matches(rule, tool, main, isSameName))) {
    return 'not-allowlisted';
  }
  return null;
}

/**
 * What a refused call says. The role, the level of the workspace or a choice of a person can be the
 * reason, so it blames none of them, and names the one place where a person changes it.
 */
export const notAllowedMessage = (action: string): string =>
  `This employee is not allowed to ${action}. A person can allow it in Settings, Extensions, unless the role forbids it.`;

/** The path in a `file:` address, or null for any other text. An address nobody can read stays as it is. */
function pathOfFileAddress(value: string): string | null {
  const address = value.replace(/[\t\n\r]/g, '').replace(/^view-source:/i, '');
  if (!/^file:/i.test(address)) return null;
  try {
    const url = new URL(address);
    const windows = url.host !== '' || /^\/[a-z](?::|%3a)/i.test(url.pathname);
    return fileURLToPath(url, { windows });
  } catch {
    return address;
  }
}

/** `file_name` is about the file, so the word before `name` counts. */
function lastWord(argument: string): string {
  const parts = words(argument);
  const last = parts.at(-1) ?? '';
  return (last === 'name' || last === 'names' ? parts.at(-2) : undefined) ?? last;
}

/**
 * The places on disk a call would touch. Servers name their arguments as they
 * like and nest them, so a full path counts wherever it stands. What may also be
 * something else counts by the name of the argument and what the tool does.
 */
export function pathArguments(toolName: string, args: Record<string, unknown>): string[] {
  const capabilities = capabilitiesOf(toolName);
  const usesDisk = capabilities.some((capability) => capability !== 'network');
  const found: string[] = [];

  const isPlace = (argument: string, value: string) => {
    if (CLEARLY_A_PLACE.test(value)) return true;
    if (value === '' || WEB_ADDRESS.test(value) || !PATH_WORD.test(argument)) return false;
    return usesDisk || (capabilities.length === 0 && LIKE_A_PLACE.test(value));
  };
  const visit = (argument: string, value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(argument, item);
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        // `{ files: { "C:/a.md": "the text" } }`
        if (CLEARLY_A_PLACE.test(key)) found.push(key);
        visit(CLEARLY_A_PLACE.test(key) ? 'text' : lastWord(key), inner);
      }
    } else if (typeof value === 'string' && !TEXT_WORDS.has(argument)) {
      const path = pathOfFileAddress(value.trim());
      if (path !== null) found.push(path);
      else if (isPlace(argument, value.trim())) found.push(value);
    }
  };
  visit('', args);
  return found;
}
