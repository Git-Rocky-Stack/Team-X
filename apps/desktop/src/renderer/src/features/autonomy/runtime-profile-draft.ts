import type { RuntimeProfile, RuntimeProfileKind } from '@team-x/shared-types';

export type RuntimeConfigField =
  | 'providerId'
  | 'model'
  | 'command'
  | 'workingDirectory'
  | 'baseUrl'
  | 'healthPath'
  | 'endpointUrl';

export interface RuntimeProfileDraft extends Record<RuntimeConfigField, string> {
  name: string;
  kind: RuntimeProfileKind;
}

interface FieldSpec {
  key: RuntimeConfigField;
  label: string;
  placeholder: string;
  /** What an empty field means, in words. */
  missing: string;
}

const PROVIDER: FieldSpec = {
  key: 'providerId',
  label: 'Provider',
  placeholder: '',
  missing: 'Workspace default',
};
const MODEL: FieldSpec = {
  key: 'model',
  label: 'Model',
  placeholder: 'Provider default',
  missing: 'Provider default',
};
const COMMAND: FieldSpec = {
  key: 'command',
  label: 'Command',
  placeholder: 'C:\\Tools\\runner.exe',
  missing: 'Not set',
};
const WORKING_DIRECTORY: FieldSpec = {
  key: 'workingDirectory',
  label: 'Working directory',
  placeholder: 'C:\\Projects\\Workspace',
  missing: 'A folder per employee',
};
const BASE_URL: FieldSpec = {
  key: 'baseUrl',
  label: 'Base URL',
  placeholder: 'http://127.0.0.1:8787',
  missing: 'Not set',
};
const HEALTH_PATH: FieldSpec = {
  key: 'healthPath',
  label: 'Health check path',
  placeholder: '/health',
  missing: '/',
};
const ENDPOINT_URL: FieldSpec = {
  key: 'endpointUrl',
  label: 'Endpoint URL',
  placeholder: 'http://127.0.0.1:8787',
  missing: 'Not set',
};

const LAUNCHER_FIELDS = [COMMAND, WORKING_DIRECTORY, ENDPOINT_URL] as const;

/** What each kind of runtime needs, in form order. */
export const RUNTIME_FIELDS: Record<RuntimeProfileKind, readonly FieldSpec[]> = {
  'teamx-internal': [PROVIDER, MODEL, WORKING_DIRECTORY],
  bash: [COMMAND, WORKING_DIRECTORY],
  http: [BASE_URL, HEALTH_PATH],
  codex: LAUNCHER_FIELDS,
  'claude-code': LAUNCHER_FIELDS,
  cursor: LAUNCHER_FIELDS,
};

const ALL_FIELDS: ReadonlySet<string> = new Set(
  Object.values(RUNTIME_FIELDS).flatMap((fields) => fields.map((field) => field.key)),
);

/** A config entry as text; blank when it is absent or not a string. */
export function configText(config: RuntimeProfile['config'], key: string): string {
  const value = config?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function draftFromProfile(
  profile: Pick<RuntimeProfile, 'name' | 'kind' | 'config'> | null,
): RuntimeProfileDraft {
  const read = (key: RuntimeConfigField) => configText(profile?.config ?? null, key);
  return {
    name: profile?.name ?? '',
    kind: profile?.kind ?? 'teamx-internal',
    providerId: read('providerId'),
    model: read('model'),
    command: read('command'),
    workingDirectory: read('workingDirectory'),
    baseUrl: read('baseUrl'),
    healthPath: read('healthPath'),
    endpointUrl: read('endpointUrl'),
  };
}

/**
 * The config to store. Saving replaces the stored one whole, so entries the
 * form does not show (secret references, environment) are carried over. A
 * change of kind drops the old kind's own fields.
 */
export function buildRuntimeConfig(
  draft: RuntimeProfileDraft,
  previous: Pick<RuntimeProfile, 'kind' | 'config'> | null,
): Record<string, unknown> {
  const fields = RUNTIME_FIELDS[draft.kind];
  const replaced =
    previous?.kind === draft.kind ? new Set<string>(fields.map((field) => field.key)) : ALL_FIELDS;
  return Object.fromEntries([
    ...Object.entries(previous?.config ?? {}).filter(([key]) => !replaced.has(key)),
    ...fields
      .map((field) => [field.key, draft[field.key].trim()] as const)
      .filter(([, value]) => value !== ''),
  ]);
}
