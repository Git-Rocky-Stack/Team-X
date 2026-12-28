import type {
  ProviderConfig,
  RuntimeProfileHealthStatus,
  RuntimeProfileSummary,
  RuntimeProfileValidation,
} from '@team-x/shared-types';

import { runtimeKindLabel } from './runtime-labels.js';
import { RUNTIME_FIELDS, configText } from './runtime-profile-draft.js';

import type { DetailFact, LampTone } from '@/components/console/index.js';
import { formatDateTime, humanize, plural } from '@/lib/format.js';

const HEALTH: Record<RuntimeProfileHealthStatus, { label: string; tone: LampTone }> = {
  unknown: { label: 'Not checked', tone: 'off' },
  healthy: { label: 'Ready', tone: 'go' },
  warning: { label: 'Needs a look', tone: 'hold' },
  error: { label: 'Failed check', tone: 'fault' },
};

/** One lamp per runtime: off beats unfinished, unfinished beats its last health check. */
export function runtimeStatus(
  profile: Pick<RuntimeProfileSummary, 'enabled' | 'executionMode' | 'lastHealthStatus'>,
): { label: string; tone: LampTone } {
  if (!profile.enabled) return { label: 'Off', tone: 'off' };
  if (profile.executionMode === 'planned') return { label: 'Not set up', tone: 'hold' };
  return HEALTH[profile.lastHealthStatus];
}

/** Secrets a config points at. The values stay in the operating system's keychain. */
export function countSecretRefs(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0;
  const entry = value as Record<string, unknown>;
  if (
    entry.type === 'secret_ref' &&
    typeof entry.providerId === 'string' &&
    typeof entry.key === 'string'
  ) {
    return 1;
  }
  return Object.values(entry).reduce<number>((sum, child) => sum + countSecretRefs(child), 0);
}

export function runtimeFacts(
  profile: RuntimeProfileSummary,
  providers: readonly ProviderConfig[],
): DetailFact[] {
  const secrets = countSecretRefs(profile.config);
  return [
    { label: 'Kind', value: runtimeKindLabel(profile.kind) },
    ...RUNTIME_FIELDS[profile.kind].map(({ key, label, missing }) => {
      const stored = configText(profile.config, key);
      const provider =
        key === 'providerId' ? providers.find((entry) => entry.id === stored) : undefined;
      return { label, value: provider?.name ?? (stored || missing) };
    }),
    ...(secrets > 0 ? [{ label: 'Secrets', value: plural(secrets, 'stored secret') }] : []),
    {
      label: 'Used by',
      value:
        profile.boundEmployeeCount > 0
          ? plural(profile.boundEmployeeCount, 'employee')
          : 'Nobody yet',
    },
    { label: 'Last checked', value: formatDateTime(profile.lastValidatedAt, 'Never') },
  ];
}

/** What a check found out that the profile itself does not already say. */
export function validationFacts(
  profile: RuntimeProfileSummary,
  validation: RuntimeProfileValidation,
): DetailFact[] {
  const known = new Set<string>(RUNTIME_FIELDS[profile.kind].map((field) => field.key));
  return [
    { label: 'Can run work', value: validation.supportsExecution ? 'Yes' : 'No' },
    ...Object.entries(validation.details ?? {})
      .filter(([key, value]) => key !== 'kind' && !known.has(key) && value !== null && value !== '')
      .map(([key, value]) => ({
        label: humanize(key),
        value: typeof value === 'object' ? JSON.stringify(value) : String(value),
      })),
  ];
}
