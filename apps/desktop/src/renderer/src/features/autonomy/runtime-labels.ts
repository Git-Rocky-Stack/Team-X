import type { RuntimeProfileKind } from '@team-x/shared-types';

interface RuntimeKind {
  value: RuntimeProfileKind;
  label: string;
  /** What has to be filled in before work can run on it. */
  description: string;
}

export const RUNTIME_KINDS: readonly RuntimeKind[] = [
  {
    value: 'teamx-internal',
    label: 'Built-in',
    description: 'Runs inside Team-X on the providers and models you have set up.',
  },
  {
    value: 'bash',
    label: 'Command line',
    description: 'Starts a local program in a working directory. Needs a command.',
  },
  {
    value: 'http',
    label: 'HTTP',
    description: 'Sends work to a runtime behind a URL. Needs a base URL.',
  },
  {
    value: 'codex',
    label: 'Codex',
    description: 'Needs a launch command or an endpoint URL before it can run work.',
  },
  {
    value: 'claude-code',
    label: 'Claude Code',
    description: 'Needs a launch command or an endpoint URL before it can run work.',
  },
  {
    value: 'cursor',
    label: 'Cursor',
    description: 'Needs a launch command or an endpoint URL before it can run work.',
  },
];

export function runtimeKindLabel(kind: RuntimeProfileKind): string {
  return RUNTIME_KINDS.find((entry) => entry.value === kind)?.label ?? kind;
}
