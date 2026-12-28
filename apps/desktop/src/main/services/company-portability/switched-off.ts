/** Lists what a package brings that could act on its own, so the person can read it first. */

import type {
  CompanyPackage,
  CompanyPackageSwitchedOffItem,
  ExtensionSummary,
  Routine,
  RoutineSchedule,
  RuntimeProfileSummary,
} from '@team-x/shared-types';

import { PORTABILITY_REDACTED_VALUE } from './redaction.js';

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const configText = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function describeRuntime({ config }: RuntimeProfileSummary): string {
  const command = configText(config?.command);
  // The kind of runtime decides which of the two is used, so name both.
  const address = [configText(config?.baseUrl), configText(config?.endpointUrl)]
    .filter(Boolean)
    .join(' or ');
  const variables = Object.keys(config?.env ?? {}).join(', ');
  return [
    command && `Runs ${command}`,
    address && `Sends work to ${address}`,
    !command && !address && 'Uses the providers set up on this machine',
    variables && `Sets ${variables}`,
  ]
    .filter(Boolean)
    .map((sentence) => `${sentence}.`)
    .join(' ');
}

function describeSchedule(schedule: RoutineSchedule): string {
  switch (schedule.triggerKind) {
    case 'interval':
      return `Every ${schedule.intervalMinutes} minutes`;
    case 'daily':
      return `Every day at ${schedule.timeOfDay}`;
    case 'weekly':
      return `Every ${WEEKDAYS[schedule.dayOfWeek] ?? 'week'} at ${schedule.timeOfDay}`;
  }
}

function describeRoutine({ schedule, workConfig }: Routine): string {
  return `${describeSchedule(schedule)}, creates the ticket "${workConfig.title}".`;
}

function describeExtension({ kind, sourceRef }: ExtensionSummary): string {
  if (sourceRef === PORTABILITY_REDACTED_VALUE) {
    return 'Its command or address was left out of the package. Set it up again here.';
  }
  return kind === 'skill' ? `Installed from ${sourceRef}.` : `Connects to ${sourceRef}.`;
}

export function listSwitchedOff({
  autonomy,
  extensions,
}: CompanyPackage): CompanyPackageSwitchedOffItem[] {
  return [
    ...(autonomy?.runtimeProfiles ?? []).map((profile) => ({
      id: `runtime-${profile.id}`,
      kind: 'runtime' as const,
      name: profile.name,
      detail: describeRuntime(profile),
    })),
    ...(autonomy?.routines ?? []).map((routine) => ({
      id: `routine-${routine.id}`,
      kind: 'routine' as const,
      name: routine.name,
      detail: describeRoutine(routine),
    })),
    ...(extensions?.extensions ?? [])
      .filter((extension) => extension.companyId !== null)
      .map((extension) => ({
        id: `extension-${extension.id}`,
        kind: extension.kind,
        name: extension.name,
        detail: describeExtension(extension),
      })),
  ];
}
