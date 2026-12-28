/** What importing a package would do, told before anything is written. */

import type {
  CompanyImportPreview,
  CompanyPackage,
  CompanyPackageMissingSecretRef,
  CompanyPackageMode,
  CompanyPackageSourceRef,
  RuntimeProfileSummary,
} from '@team-x/shared-types';

import { buildImportPlan } from '../company-import-plan.js';
import { collectRuntimeSecretRefs } from '../runtime-secret-refs.js';

import type { CompanyPortabilityServiceDeps, PortabilityCompaniesRepo } from './dependencies.js';
import { PORTABILITY_PACKAGE_VERSION } from './package-source.js';
import { isSensitiveFieldKey } from './redaction.js';
import { listSwitchedOff } from './switched-off.js';

function normalizeSlugCandidate(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

function trimSlugWithSuffix(base: string, suffix: string): string {
  const cleanBase = normalizeSlugCandidate(base) || 'workspace';
  const cleanSuffix = normalizeSlugCandidate(suffix) || 'copy';
  const maxBaseLength = Math.max(1, 63 - cleanSuffix.length - 1);
  return `${cleanBase.slice(0, maxBaseLength)}-${cleanSuffix}`;
}

function suggestAvailableSlug(
  companiesRepo: Pick<PortabilityCompaniesRepo, 'getBySlug'>,
  baseSlug: string,
  mode: CompanyPackageMode,
): string {
  const normalizedBase = normalizeSlugCandidate(baseSlug) || 'workspace';
  if (!companiesRepo.getBySlug(normalizedBase)) {
    return normalizedBase;
  }
  const flavor = mode === 'template' ? 'template' : 'imported';
  const flavoredBase = trimSlugWithSuffix(normalizedBase, flavor);
  if (!companiesRepo.getBySlug(flavoredBase)) {
    return flavoredBase;
  }
  for (let index = 2; index < 1000; index += 1) {
    const candidate = trimSlugWithSuffix(normalizedBase, `${flavor}-${index}`);
    if (!companiesRepo.getBySlug(candidate)) {
      return candidate;
    }
  }
  throw new Error('[portability] unable to derive an available company slug after 999 attempts');
}

const lastKey = (path: string) => path.split('.').at(-1) ?? path;

/** Whether a value left out of the package has to be entered again. Dates and old folders do not. */
function isMissedAfterImport(path: string): boolean {
  return (
    isSensitiveFieldKey(lastKey(path)) ||
    path.includes('.config.env.') ||
    path.endsWith('.sourceRef')
  );
}

/** Says whose value it was: the path itself holds only ids. */
function nameRemovedValue(path: string, packageData: CompanyPackage): string {
  const [list, id] = path.split('.');
  const value = path.endsWith('.sourceRef') ? 'command or address' : lastKey(path);
  const owners = {
    runtimeProfiles: packageData.autonomy?.runtimeProfiles,
    extensions: packageData.extensions?.extensions,
  }[String(list)];
  const owner = owners?.find((entry) => entry.id === id)?.name;
  return `${owner ?? (list === 'authorityGrants' ? 'A permission' : 'Workspace')}: ${value}`;
}

function collectMissingSecretRefs(packageData: CompanyPackage): CompanyPackageMissingSecretRef[] {
  const missing = new Map<string, CompanyPackageMissingSecretRef>();
  for (const path of packageData.manifest.redactions) {
    if (!isMissedAfterImport(path)) continue;
    missing.set(path, {
      id: path,
      path,
      label: nameRemovedValue(path, packageData),
      source: 'redacted-field',
      bindable: false,
    });
  }
  for (const profile of packageData.autonomy?.runtimeProfiles ?? []) {
    for (const entry of collectRuntimeSecretRefs(
      profile.config,
      `runtimeProfiles.${profile.id}.config`,
    )) {
      const id = `${entry.path}:${entry.ref.providerId}:${entry.ref.key}`;
      missing.set(id, {
        id,
        path: entry.path,
        label: `${profile.name}: ${entry.ref.providerId} ${entry.ref.key}`,
        source: 'runtime-secret-ref',
        providerId: entry.ref.providerId,
        key: entry.ref.key,
        bindable: entry.ref.key === 'apiKey',
      });
    }
  }
  return Array.from(missing.values()).sort((left, right) => left.path.localeCompare(right.path));
}

function runtimeProfileKinds(packageData: CompanyPackage): RuntimeProfileSummary['kind'][] {
  return Array.from(
    new Set((packageData.autonomy?.runtimeProfiles ?? []).map((profile) => profile.kind)),
  ).sort();
}

function buildRuntimeTemplateNotes(
  packageData: CompanyPackage,
  missingSecrets: string[],
): string[] {
  const profiles = packageData.autonomy?.runtimeProfiles ?? [];
  if (profiles.length === 0) return [];

  const manifest = packageData.manifest;
  const notes: string[] = [
    `${profiles.length} runtime profile${profiles.length === 1 ? '' : 's'} included (${runtimeProfileKinds(packageData).join(', ')}). Validate each adapter on this host before assigning live work.`,
  ];

  if (manifest.mode === 'template') {
    notes.push(
      'Template installs reset runtime health state, so launcher paths, endpoints, and local workspaces must be revalidated after installation.',
    );
  }
  if (manifest.compatibility.includes('native-runtime-paths-may-require-manual-reconfiguration')) {
    notes.push('At least one runtime profile references a native path that may not exist here.');
  }
  if (manifest.compatibility.includes('external-runtime-endpoints-may-require-host-access')) {
    notes.push(
      'At least one runtime profile points at an external endpoint that must be reachable from this host.',
    );
  }
  if (
    manifest.compatibility.includes('runtime-secret-refs-require-rebinding') ||
    missingSecrets.some((secret) => secret.startsWith('runtimeProfiles.'))
  ) {
    notes.push(
      'Runtime secret references or redacted runtime config values must be rebound locally.',
    );
  }
  if (manifest.compatibility.includes('planned-runtime-adapters-need-launcher-or-endpoint')) {
    notes.push(
      'One or more adapter profiles are still planned until a launcher command or endpoint URL is configured.',
    );
  }

  return notes;
}

function humanizeCompatibility(entry: string): string {
  return entry.replace(/-/g, ' ');
}

function parseMajorVersion(version: string): number | null {
  const match = /^(\d+)/.exec(version.trim());
  if (!match) return null;
  const major = match[1];
  if (!major) return null;
  return Number.parseInt(major, 10);
}

function createImportWarnings(
  packageData: CompanyPackage,
  deps: Pick<CompanyPortabilityServiceDeps, 'appVersion' | 'companiesRepo'>,
  suggestedSlug: string,
): string[] {
  const warnings: string[] = [];
  const manifest = packageData.manifest;

  if (manifest.packageVersion !== PORTABILITY_PACKAGE_VERSION) {
    warnings.push(
      `Package version ${manifest.packageVersion} differs from the supported version ${PORTABILITY_PACKAGE_VERSION}. Import may be blocked until Team-X is upgraded.`,
    );
  }

  const sourceMajor = parseMajorVersion(manifest.sourceAppVersion);
  const targetMajor = parseMajorVersion(deps.appVersion);
  if (sourceMajor !== null && targetMajor !== null && sourceMajor !== targetMajor) {
    warnings.push(
      `Package was exported from Team-X ${manifest.sourceAppVersion} while this workspace is running ${deps.appVersion}. Review runtime and extension settings after import.`,
    );
  }

  if (suggestedSlug !== normalizeSlugCandidate(packageData.company.slug)) {
    warnings.push(
      `Slug "${packageData.company.slug}" is already in use locally. Import will default to "${suggestedSlug}" unless you override it.`,
    );
  }

  if (manifest.redactions.length > 0) {
    warnings.push(
      `This package was exported with ${manifest.redactions.length} redacted fields. Reconfigure sensitive settings after import.`,
    );
  }

  if (manifest.sharingMode === 'invited') {
    warnings.push(
      'This package expects invited sharing posture. Recreate invited operator memberships after import because Team-X still bootstraps a local owner by default.',
    );
  }

  if (manifest.sharingMode === 'cloud') {
    warnings.push(
      'This package expects cloud sharing posture. Team-X will preserve that metadata, but hosted operator sync is not active yet.',
    );
  }

  for (const compatibility of manifest.compatibility) {
    warnings.push(`Compatibility note: ${humanizeCompatibility(compatibility)}.`);
  }

  if ((packageData.starterAssets?.length ?? 0) > 0) {
    warnings.push(
      `${packageData.starterAssets?.length ?? 0} starter asset(s) are preserved in package metadata but are not materialized during import yet.`,
    );
  }

  if (packageData.extensions?.extensions?.some((extension) => extension.companyId === null)) {
    warnings.push(
      'Global or template-backed extensions may need to be reinstalled locally after import.',
    );
  }

  if ((packageData.employees ?? []).some((employee) => !employee.rolePackId)) {
    warnings.push(
      'Some employees do not include role-pack metadata. Team-X will default those rows to the official role pack on import.',
    );
  }

  return warnings;
}

export function buildImportPreview(
  packageData: CompanyPackage,
  deps: Pick<CompanyPortabilityServiceDeps, 'appVersion' | 'companiesRepo' | 'providerExists'>,
  source: CompanyPackageSourceRef,
): CompanyImportPreview {
  const suggestedSlug = suggestAvailableSlug(
    deps.companiesRepo,
    packageData.company.slug,
    packageData.manifest.mode,
  );
  const missingSecretRefs = collectMissingSecretRefs(packageData);
  const missingSecrets = missingSecretRefs.map((entry) => entry.path);
  return {
    manifest: packageData.manifest,
    warnings: createImportWarnings(packageData, deps, suggestedSlug),
    missingSecrets,
    missingSecretRefs,
    suggestedCompanyName: packageData.company.name,
    suggestedSlug,
    runtimeProfileCount: packageData.autonomy?.runtimeProfiles?.length ?? 0,
    runtimeProfileKinds: runtimeProfileKinds(packageData),
    runtimeTemplateNotes: buildRuntimeTemplateNotes(packageData, missingSecrets),
    plan: buildImportPlan({
      packageData,
      source,
      suggestedSlug,
      renamed: suggestedSlug !== normalizeSlugCandidate(packageData.company.slug),
      missingSecretRefs,
      providerExists: deps.providerExists,
    }),
    switchedOff: listSwitchedOff(packageData),
    source,
  };
}
