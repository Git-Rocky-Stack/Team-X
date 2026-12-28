import type {
  CompanyImportPreview,
  CompanyPackageMissingSecretRef,
  CompanyPackageSecretBinding,
} from '@team-x/shared-types';

/** Secrets the package was exported without. Older packages only list their paths. */
export function missingSecrets(preview: CompanyImportPreview): CompanyPackageMissingSecretRef[] {
  return (
    preview.missingSecretRefs ??
    preview.missingSecrets.map((path) => ({
      id: path,
      path,
      label: path,
      source: 'redacted-field',
      bindable: false,
    }))
  );
}

/** The typed keys that can be stored with the import. Blank and unbindable ones are left out. */
export function secretBindings(
  refs: readonly CompanyPackageMissingSecretRef[],
  typed: Readonly<Record<string, string>>,
): CompanyPackageSecretBinding[] {
  return refs.flatMap((ref) => {
    const value = typed[ref.id]?.trim();
    if (!ref.bindable || ref.key !== 'apiKey' || !ref.providerId || !value) return [];
    return [{ providerId: ref.providerId, key: 'apiKey' as const, value }];
  });
}
