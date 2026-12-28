import { isAbsolute, win32 as pathWin32, posix } from 'node:path';

import {
  type AuthorityGrant,
  CEO_ROLE_ID,
  CEO_SHELL_CAPABILITY,
  type EffectiveAuthorityEntry,
  type EffectiveAuthoritySnapshot,
} from '@team-x/shared-types';

import { parseStringArray } from '../db/json-columns.js';

import { followLinks } from './follow-links.js';

interface AuthorityResolverEmployeeRow {
  id: string;
  companyId: string;
  roleId: string;
  toolsAllowedJson: string;
  toolsDeniedJson: string;
}

export interface AuthorityResolverEmployeesRepo {
  getById(id: string): AuthorityResolverEmployeeRow | null;
}

interface AuthorityResolverGrantRow {
  id: string;
  scopeKind: AuthorityGrant['scopeKind'];
  scopeId: string;
  resourceKind: AuthorityGrant['resourceKind'];
  resourceId: string;
  permission: AuthorityGrant['permission'];
  metadataJson: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AuthorityResolverAuthorityRepo {
  listForEmployee(companyId: string, employeeId: string): AuthorityResolverGrantRow[];
}

export interface AuthorityResolverServiceDeps {
  employeesRepo: AuthorityResolverEmployeesRepo;
  authorityRepo: AuthorityResolverAuthorityRepo;
  hardDeniedCapabilities?: string[];
  hardDeniedPaths?: string[];
  /** Where `{{documents}}`, `{{desktop}}` and `{{downloads}}` are on this machine. */
  knownFolders?: Partial<Record<KnownFolder, string>>;
  /** Where a path really leads. */
  followLinks?: (path: string) => Promise<string>;
}

export type KnownFolder = 'documents' | 'desktop' | 'downloads';

export interface AuthorityResolverService {
  resolveEmployee(companyId: string, employeeId: string): EffectiveAuthoritySnapshot;
  evaluatePath(companyId: string, employeeId: string, candidatePath: string): PathAuthorityDecision;
  /**
   * Whether an employee's tools may touch a path. Without folder permissions any
   * path is open. Allowing one folder closes the rest, unless only extensions were
   * allowed theirs. A limit also holds for the folder it leads to through a link, and
   * for a path that reaches it through one.
   */
  isPathAllowed(companyId: string, employeeId: string, candidatePath: string): Promise<boolean>;
}

type ResolverSourceKind = EffectiveAuthorityEntry['sourceKind'];
type ResourceKind = EffectiveAuthorityEntry['resourceKind'];

interface LayeredEntry extends EffectiveAuthorityEntry {
  precedence: number;
}

interface MatchedPathEntry {
  entry: EffectiveAuthorityEntry;
  normalizedGrantPath: string;
}

export interface PathAuthorityDecision {
  normalizedPath: string;
  permission: AuthorityGrant['permission'] | 'inherit';
  matchedEntry: EffectiveAuthorityEntry | null;
}

const PRECEDENCE: Record<ResolverSourceKind, number> = {
  'role-default': 0,
  extension: 1,
  company: 2,
  employee: 3,
  'hard-deny': 4,
};
const BELOW_ALL = -1;

/**
 * What an extension was allowed comes on top of what people and roles decided. It
 * closes nothing else, and every other rule about the same thing goes before it.
 */
function isExtra({
  sourceKind,
  permission,
}: Pick<EffectiveAuthorityEntry, 'sourceKind' | 'permission'>): boolean {
  return sourceKind === 'extension' && permission === 'allow';
}

const PERMISSION_WEIGHT: Record<AuthorityGrant['permission'], number> = {
  allow: 0,
  prompt: 1,
  deny: 2,
};

/** The closer scope decides. Within one scope the stricter permission does. */
function overrides(next: LayeredEntry, current: LayeredEntry): boolean {
  if (next.precedence !== current.precedence) return next.precedence > current.precedence;
  return PERMISSION_WEIGHT[next.permission] >= PERMISSION_WEIGHT[current.permission];
}

function uniqueNames(json: string | null | undefined): string[] {
  const names = parseStringArray(json).map((name) => name.trim());
  return [...new Set(names)].filter((name) => name.length > 0);
}

interface RoleTools {
  allowed: string[];
  denied: string[];
}

/**
 * What the role allows and denies. The CEO has the shell where the workspace gives
 * it to everyone else, also one hired while the role still denied it.
 */
function roleTools(
  employee: AuthorityResolverEmployeeRow,
  grants: readonly AuthorityResolverGrantRow[],
): RoleTools {
  const allowed = uniqueNames(employee.toolsAllowedJson);
  const denied = uniqueNames(employee.toolsDeniedJson);
  if (employee.roleId !== CEO_ROLE_ID) return { allowed, denied };

  // A level lists what it allows. Without one, a role with a list has to name the shell itself.
  const hasLevel = grants.some(
    ({ scopeKind, resourceKind, permission }) =>
      scopeKind === 'company' && resourceKind === 'capability' && permission === 'allow',
  );
  return {
    allowed: hasLevel || allowed.length === 0 ? allowed : [...allowed, 'shell'],
    denied: denied.filter((name) => name !== 'shell'),
  };
}

function isCeoShell({ resourceKind, resourceId }: AuthorityResolverGrantRow): boolean {
  return resourceKind === 'capability' && resourceId === CEO_SHELL_CAPABILITY;
}

function sortEntries(a: EffectiveAuthorityEntry, b: EffectiveAuthorityEntry): number {
  if (a.resourceKind !== b.resourceKind) return a.resourceKind.localeCompare(b.resourceKind);
  return a.resourceId.localeCompare(b.resourceId);
}

/** Windows opens `\\?\C:\x`, `\\.\C:\x` and `\??\C:\x` as `C:\x`, and `\\?\UNC\server\x` as `\\server\x`. */
function withoutDevicePrefix(path: string): string {
  return path.replace(
    /^(?:[\\/]{2}[?.]|[\\/]\?\?)[\\/](?:(UNC[\\/])|(?=[a-z]:))/i,
    (_prefix, share?: string) => (share ? '\\\\' : ''),
  );
}

const isShare = (path: string) => /^[\\/]{2}/.test(path);

/** Windows ignores dots and spaces at the end of a name: `secret. ` opens `secret`. */
function withoutTrailingDots(name: string): string {
  let end = name.length;
  while (end > 0 && (name[end - 1] === '.' || name[end - 1] === ' ')) end -= 1;
  return name.slice(0, end);
}

function normalizeAuthorityPath(value: string): string {
  const trimmed = withoutDevicePrefix(value.trim());
  if (trimmed.length === 0) {
    throw new Error('[authority] path is required');
  }

  const normalized = pathWin32
    .normalize(trimmed.replace(/\//g, '\\'))
    .replace(/\\/g, '/')
    .toLowerCase();
  if (/^[a-z]:$/.test(normalized)) return `${normalized}/`;
  const windowsRoot = /^(?:[a-z]:\/?|\/\/)/.exec(normalized)?.[0];
  if (windowsRoot !== undefined) {
    const names = normalized.slice(windowsRoot.length).split('/').map(withoutTrailingDots);
    return windowsRoot + names.filter(Boolean).join('/');
  }
  return normalized.length > 1 && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
}

function pathGrantMatches(grantPath: string, candidatePath: string): boolean {
  if (grantPath === candidatePath) return true;
  if (/^[a-z]:\/$/.test(grantPath)) {
    return candidatePath.startsWith(grantPath);
  }
  return candidatePath.startsWith(`${grantPath}/`);
}

function compareMatchedPathEntries(a: MatchedPathEntry, b: MatchedPathEntry): number {
  if (isExtra(a.entry) !== isExtra(b.entry)) return isExtra(a.entry) ? 1 : -1;
  if (a.normalizedGrantPath.length !== b.normalizedGrantPath.length) {
    return b.normalizedGrantPath.length - a.normalizedGrantPath.length;
  }
  const precedenceDiff = PRECEDENCE[b.entry.sourceKind] - PRECEDENCE[a.entry.sourceKind];
  if (precedenceDiff !== 0) return precedenceDiff;
  return PERMISSION_WEIGHT[b.entry.permission] - PERMISSION_WEIGHT[a.entry.permission];
}

export function createAuthorityResolverService(
  deps: AuthorityResolverServiceDeps,
): AuthorityResolverService {
  const hardDeniedCapabilities = Array.from(new Set(deps.hardDeniedCapabilities ?? []));
  const hardDeniedPaths = Array.from(new Set(deps.hardDeniedPaths ?? []));

  /** The rules in force, and the kinds of thing a person or a role allows by name. */
  function resolveRules(
    companyId: string,
    employeeId: string,
  ): { snapshot: EffectiveAuthoritySnapshot; allowedByName: ReadonlySet<ResourceKind> } {
    const employee = deps.employeesRepo.getById(employeeId);
    if (!employee) {
      throw new Error(`[authority] resolveEmployee: employee not found: ${employeeId}`);
    }
    if (employee.companyId !== companyId) {
      throw new Error(
        `[authority] resolveEmployee: employee ${employeeId} does not belong to company ${companyId}`,
      );
    }

    const effective = new Map<string, LayeredEntry>();
    const allowlist = new Set<string>();
    const denylist = new Set<string>();
    const allowedByName = new Set<ResourceKind>();

    function apply(entry: EffectiveAuthorityEntry) {
      const key = `${entry.resourceKind}:${entry.resourceId}`;
      const layered: LayeredEntry = {
        ...entry,
        precedence: isExtra(entry) ? BELOW_ALL : PRECEDENCE[entry.sourceKind],
      };
      if (entry.permission === 'allow' && !isExtra(entry)) allowedByName.add(entry.resourceKind);
      const existing = effective.get(key);
      if (!existing || overrides(layered, existing)) effective.set(key, layered);
    }

    const stored = deps.authorityRepo.listForEmployee(companyId, employeeId);
    const grants = stored.filter((grant) => !isCeoShell(grant));
    const role = roleTools(employee, grants);

    for (const toolName of role.allowed) {
      apply({
        resourceKind: 'capability',
        resourceId: toolName,
        permission: 'allow',
        sourceKind: 'role-default',
        sourceId: employeeId,
      });
    }
    for (const toolName of role.denied) {
      apply({
        resourceKind: 'capability',
        resourceId: toolName,
        permission: 'deny',
        sourceKind: 'role-default',
        sourceId: employeeId,
      });
    }

    for (const grant of grants) {
      apply({
        resourceKind: grant.resourceKind,
        resourceId: grant.resourceId,
        permission: grant.permission,
        sourceKind: grant.scopeKind === 'extension' ? 'extension' : grant.scopeKind,
        sourceId: grant.scopeId,
      });
    }

    for (const capability of hardDeniedCapabilities) {
      apply({
        resourceKind: 'capability',
        resourceId: capability,
        permission: 'deny',
        sourceKind: 'hard-deny',
        sourceId: 'platform',
      });
    }
    // Off means off: no level and no permission of the CEO's own brings the shell back.
    if (
      employee.roleId === CEO_ROLE_ID &&
      stored.some((grant) => isCeoShell(grant) && grant.permission !== 'allow')
    ) {
      apply({
        resourceKind: 'capability',
        resourceId: 'shell',
        permission: 'deny',
        sourceKind: 'hard-deny',
        sourceId: companyId,
      });
    }
    for (const path of hardDeniedPaths) {
      apply({
        resourceKind: 'path',
        resourceId: path,
        permission: 'deny',
        sourceKind: 'hard-deny',
        sourceId: 'platform',
      });
    }

    const entries = Array.from(effective.values())
      .map(({ precedence: _precedence, ...entry }) => entry)
      .sort(sortEntries);

    for (const entry of entries) {
      if (entry.resourceKind !== 'capability') continue;
      // Nothing can ask in the middle of a run, so "ask first" is a no until it is allowed.
      if (entry.permission !== 'allow') {
        denylist.add(entry.resourceId);
        allowlist.delete(entry.resourceId);
        continue;
      }
      if (!denylist.has(entry.resourceId)) allowlist.add(entry.resourceId);
    }
    // An empty allow list means "no limit", so one that denials emptied has to say "nothing".
    if (allowlist.size === 0 && allowedByName.has('capability')) denylist.add('*');

    const snapshot = {
      companyId,
      employeeId,
      entries,
      // Only extensions were allowed something, so nobody set a limit.
      toolsAllowed: allowedByName.has('capability') ? Array.from(allowlist).sort() : [],
      toolsDenied: Array.from(denylist).sort(),
    };
    return { snapshot, allowedByName };
  }

  function resolveEmployee(companyId: string, employeeId: string): EffectiveAuthoritySnapshot {
    return resolveRules(companyId, employeeId).snapshot;
  }

  function expandKnownFolder(path: string): string {
    return path.replace(
      /^\{\{(documents|desktop|downloads)\}\}/,
      (token, name: KnownFolder) => deps.knownFolders?.[name] ?? token,
    );
  }

  /** The rule that decides about a path. A folder can have more than one name. */
  function matchPath(
    entries: readonly EffectiveAuthorityEntry[],
    candidatePath: string,
    namesOf: (folder: string, entry: EffectiveAuthorityEntry) => readonly string[] = (folder) => [
      folder,
    ],
  ): PathAuthorityDecision {
    const normalizedPath = normalizeAuthorityPath(candidatePath);
    const matches = entries
      .filter((entry) => entry.resourceKind === 'path')
      .flatMap((entry) =>
        namesOf(expandKnownFolder(entry.resourceId), entry).map(
          (name): MatchedPathEntry => ({
            entry,
            normalizedGrantPath: normalizeAuthorityPath(name),
          }),
        ),
      )
      .filter((entry) => pathGrantMatches(entry.normalizedGrantPath, normalizedPath))
      .sort(compareMatchedPathEntries);

    const matched = matches[0]?.entry ?? null;
    return {
      normalizedPath,
      permission: matched?.permission ?? 'inherit',
      matchedEntry: matched,
    };
  }

  function evaluatePath(
    companyId: string,
    employeeId: string,
    candidatePath: string,
  ): PathAuthorityDecision {
    return matchPath(resolveEmployee(companyId, employeeId).entries, candidatePath);
  }

  /** The path as written and where it really leads, which can be the same. */
  async function namesOfPath(path: string): Promise<string[]> {
    // Looking up a share would sign in to whatever server the path names.
    if (!isAbsolute(path) || isShare(path)) return [path];
    const target = await (deps.followLinks ?? followLinks)(path).catch(() => path);
    return target === path ? [path] : [path, target];
  }

  async function isPathAllowed(
    companyId: string,
    employeeId: string,
    candidatePath: string,
  ): Promise<boolean> {
    const { snapshot, allowedByName } = resolveRules(companyId, employeeId);
    const limits = snapshot.entries.filter((entry) => entry.resourceKind === 'path');
    if (limits.every(isExtra)) return true;
    const candidate = withoutDevicePrefix(candidatePath.trim());
    // A relative path could be anywhere, a denied folder included.
    if (!posix.isAbsolute(candidate) && !pathWin32.isAbsolute(candidate)) return false;
    // So could a second colon: `C:\x::$INDEX_ALLOCATION` opens `C:\x`.
    if (/^[a-z]:[^:]*:/i.test(candidate)) return false;

    const folders = limits.map((entry) => expandKnownFolder(entry.resourceId));
    const names = new Map(
      await Promise.all(folders.map(async (f) => [f, await namesOfPath(f)] as const)),
    );
    return (await namesOfPath(candidate)).every((path) => {
      // Somebody approved the folder an extension named, not another one behind a link.
      const { permission } = matchPath(limits, path, (folder, entry) =>
        isExtra(entry) ? [folder] : (names.get(folder) ?? [folder]),
      );
      if (permission !== 'inherit') return permission === 'allow';
      // A share can lead to any folder, on this computer too, so only a rule that names it opens it.
      return !allowedByName.has('path') && !isShare(path);
    });
  }

  return {
    resolveEmployee,
    evaluatePath,
    isPathAllowed,
  };
}
