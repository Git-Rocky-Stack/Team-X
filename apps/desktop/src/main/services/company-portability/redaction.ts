/** Takes secrets, and what only means something on this machine, out of an export. */

import type {
  AuthorityGrant,
  CompanyPackageMode,
  CompanySettings,
  ExtensionSummary,
  RuntimeProfileSummary,
} from '@team-x/shared-types';

import { collectRuntimeSecretRefs, isRuntimeSecretRef } from '../runtime-secret-refs.js';

export const PORTABILITY_REDACTED_VALUE = '__TEAMX_REDACTED__';

/**
 * Cross-platform "is this a host-specific native filesystem path?" check.
 * Node's `path.isAbsolute` is platform-aware: on Linux/macOS it returns
 * false for `C:/Tools/foo`, on Windows it returns false for `/usr/bin/foo`.
 * That breaks portability compatibility flags — a manifest exported from
 * a Windows host has Windows paths regardless of which host re-imports it
 * later. We want to flag a path as host-specific whenever it looks
 * absolute on ANY platform.
 *
 * Covers:
 *   - Windows drive-letter paths (`C:\foo`, `D:/bar`)
 *   - Windows UNC paths (`\\server\share`)
 *   - Unix absolute paths (`/usr/bin/foo`, `/var/log/baz`)
 *   - Tilde-prefixed home paths (`~/foo` — POSIX shells expand this)
 */
function isHostSpecificNativePath(value: string): boolean {
  if (value.length === 0) return false;
  if (/^[a-z]:[\\/]/i.test(value)) return true; // Windows drive letter
  if (value.startsWith('\\\\')) return true; // Windows UNC
  if (value.startsWith('/')) return true; // Unix absolute
  if (value.startsWith('~/') || value === '~') return true; // POSIX home
  return false;
}

function normalizeSecretKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function isSensitiveFieldKey(key: string): boolean {
  const normalized = normalizeSecretKey(key);
  if (
    normalized === 'apikey' ||
    normalized === 'accesstoken' ||
    normalized === 'bearertoken' ||
    normalized === 'token' ||
    normalized === 'secret' ||
    normalized === 'password' ||
    normalized === 'authorization' ||
    normalized === 'authheader' ||
    normalized === 'headers' ||
    normalized === 'cookie' ||
    normalized === 'cookies' ||
    normalized === 'env'
  ) {
    return true;
  }
  return (
    normalized.endsWith('apikey') ||
    normalized.endsWith('token') ||
    normalized.endsWith('secret') ||
    normalized.endsWith('password')
  );
}

function sanitizePortableValue(value: unknown, path: string, redactions: Set<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((entry, index) =>
      sanitizePortableValue(entry, `${path}[${index}]`, redactions),
    );
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const childPath = path.length > 0 ? `${path}.${key}` : key;
    if (isSensitiveFieldKey(key)) {
      redactions.add(childPath);
      next[key] = PORTABILITY_REDACTED_VALUE;
      continue;
    }
    next[key] = sanitizePortableValue(child, childPath, redactions);
  }
  return next;
}

function isPortableRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

/** The name of a variable does not say whether it is a secret, so every plain value goes. */
function redactEnvironment(
  env: Record<string, unknown>,
  path: string,
  redactions: Set<string>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(env).map(([name, value]) => {
      if (isRuntimeSecretRef(value)) return [name, value];
      redactions.add(`${path}.${name}`);
      return [name, PORTABILITY_REDACTED_VALUE];
    }),
  );
}

function sanitizeRuntimeConfigValue(
  value: unknown,
  path: string,
  redactions: Set<string>,
): unknown {
  if (Array.isArray(value)) {
    return value.map((entry, index) =>
      sanitizeRuntimeConfigValue(entry, `${path}[${index}]`, redactions),
    );
  }
  if (isRuntimeSecretRef(value)) {
    return value;
  }
  if (!isPortableRecord(value)) {
    return value;
  }

  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const childPath = path.length > 0 ? `${path}.${key}` : key;
    const normalizedKey = normalizeSecretKey(key);
    if (normalizedKey === 'env' && isPortableRecord(child)) {
      next[key] = redactEnvironment(child, childPath, redactions);
      continue;
    }
    if (isRuntimeSecretRef(child)) {
      next[key] = child;
      continue;
    }
    if (isSensitiveFieldKey(key)) {
      redactions.add(childPath);
      next[key] = PORTABILITY_REDACTED_VALUE;
      continue;
    }
    next[key] = sanitizeRuntimeConfigValue(child, childPath, redactions);
  }
  return next;
}

export function sanitizeCompanySettings(
  settings: CompanySettings,
  redactions: Set<string>,
): CompanySettings {
  const cloned =
    (sanitizePortableValue(settings, 'company.settings', redactions) as CompanySettings) ?? {};
  if (!cloned.sharing) return cloned;
  if (cloned.sharing.lastExportedAt !== undefined) {
    cloned.sharing.lastExportedAt = undefined;
    redactions.add('company.settings.sharing.lastExportedAt');
  }
  if (cloned.sharing.lastExportMode !== undefined) {
    cloned.sharing.lastExportMode = undefined;
    redactions.add('company.settings.sharing.lastExportMode');
  }
  if (Object.keys(cloned.sharing).length === 0) {
    cloned.sharing = undefined;
  }
  return cloned;
}

export function sanitizeExtensionSummary(
  extension: ExtensionSummary,
  redactions: Set<string>,
  compatibility: Set<string>,
): ExtensionSummary {
  const manifest = extension.manifest
    ? (sanitizePortableValue(
        extension.manifest,
        `extensions.${extension.id}.manifest`,
        redactions,
      ) as Record<string, unknown>)
    : null;
  if (manifest && 'snapshotDir' in manifest) {
    manifest.snapshotDir = undefined;
    redactions.add(`extensions.${extension.id}.manifest.snapshotDir`);
  }
  if (manifest && 'runtimeServerId' in manifest) {
    manifest.runtimeServerId = undefined;
    redactions.add(`extensions.${extension.id}.manifest.runtimeServerId`);
  }

  if (extension.kind === 'skill') {
    compatibility.add('skill-manifests-do-not-embed-local-prompt-snapshots');
    if (extension.sourceKind === 'local') {
      compatibility.add('local-skills-may-require-manual-reinstall');
    }
  }
  // For a server the operator added this is its whole command line or address, keys included.
  const isOwnServer = extension.kind === 'mcp' && extension.sourceKind !== 'template';
  if (isOwnServer) {
    compatibility.add('mcp-runtime-launchers-may-require-manual-reconfiguration');
    redactions.add(`extensions.${extension.id}.sourceRef`);
  }

  return {
    ...extension,
    sourceRef: isOwnServer ? PORTABILITY_REDACTED_VALUE : extension.sourceRef,
    manifest,
  };
}

export function sanitizeAuthorityGrant(
  grant: AuthorityGrant,
  redactions: Set<string>,
): AuthorityGrant {
  return {
    ...grant,
    metadata: grant.metadata
      ? (sanitizePortableValue(
          grant.metadata,
          `authorityGrants.${grant.id}.metadata`,
          redactions,
        ) as Record<string, unknown>)
      : null,
  };
}

export function sanitizeRuntimeProfile(
  profile: RuntimeProfileSummary,
  mode: CompanyPackageMode,
  redactions: Set<string>,
  compatibility: Set<string>,
): RuntimeProfileSummary {
  const config = profile.config
    ? (sanitizeRuntimeConfigValue(
        profile.config,
        `runtimeProfiles.${profile.id}.config`,
        redactions,
      ) as Record<string, unknown>)
    : null;

  const command = typeof profile.config?.command === 'string' ? profile.config.command : null;
  const workingDirectory =
    typeof profile.config?.workingDirectory === 'string' ? profile.config.workingDirectory : null;
  const baseUrl = typeof profile.config?.baseUrl === 'string' ? profile.config.baseUrl : null;
  const endpointUrl =
    typeof profile.config?.endpointUrl === 'string' ? profile.config.endpointUrl : null;

  if (mode === 'template') {
    compatibility.add('template-runtime-profiles-require-host-validation');
  }
  if (profile.executionMode === 'planned') {
    compatibility.add('planned-runtime-adapters-need-launcher-or-endpoint');
  }
  if (
    (command && isHostSpecificNativePath(command)) ||
    (workingDirectory && isHostSpecificNativePath(workingDirectory))
  ) {
    compatibility.add('native-runtime-paths-may-require-manual-reconfiguration');
  }
  if (baseUrl || endpointUrl) {
    compatibility.add('external-runtime-endpoints-may-require-host-access');
  }
  if (collectRuntimeSecretRefs(config, `runtimeProfiles.${profile.id}.config`).length > 0) {
    compatibility.add('runtime-secret-refs-require-rebinding');
  }

  return {
    ...profile,
    config,
    lastHealthStatus: mode === 'template' ? 'unknown' : profile.lastHealthStatus,
    lastHealthMessage: mode === 'template' ? null : profile.lastHealthMessage,
    lastValidatedAt: mode === 'template' ? null : profile.lastValidatedAt,
  };
}
