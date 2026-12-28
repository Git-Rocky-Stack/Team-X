import type { IpcExecuteResult, IpcIntentName, IpcParseResult } from '@team-x/shared-types';

import type { ActiveView } from '@/store/app-store.js';

/** The intent behind a parse result, whichever way the classifier answered. */
export function parsedIntent(result: IpcParseResult): IpcIntentName {
  return result.kind === 'needs_clarification' ? result.pending.intent : result.intent;
}

export function parsedEntities(result: IpcParseResult): Record<string, string> {
  return result.kind === 'needs_clarification' ? result.pending.entities : result.entities;
}

/**
 * Words people use for each view, most specific first: "the telemetry
 * dashboard" has to find Telemetry, so the dashboard is tried last.
 */
const VIEW_WORDS: readonly (readonly [ActiveView, readonly string[]])[] = [
  ['autonomy', ['autonomy']],
  ['org', ['org', 'organization', 'orgchart', 'team']],
  ['projects', ['project', 'projects', 'goal', 'goals']],
  ['tickets', ['ticket', 'tickets']],
  ['meetings', ['meeting', 'meetings']],
  ['chat', ['chat', 'chats', 'thread', 'threads']],
  ['files', ['file', 'files', 'vault']],
  ['telemetry', ['telemetry', 'cost', 'costs', 'usage', 'spend']],
  ['audit', ['audit']],
  ['models', ['model', 'models']],
  ['user-guide', ['guide', 'help']],
  ['settings', ['setting', 'settings', 'preferences']],
  ['dashboard', ['dashboard', 'home', 'mission']],
];

/** The view a person or the classifier means by `spoken`; null when nothing matches. */
export function resolveView(spoken: string): ActiveView | null {
  const words = new Set(spoken.toLowerCase().split(/[^a-z]+/));
  return VIEW_WORDS.find(([, names]) => names.some((name) => words.has(name)))?.[0] ?? null;
}

/** The view a `/show <view>` command names; null for any other slash command. */
export function slashView(input: string): ActiveView | null {
  const target = /^\/show\s+(.+)$/i.exec(input.trim())?.[1];
  return target ? resolveView(target) : null;
}

/** The ticket Undo would close again. Nothing else a command does has a way back. */
export function undoableTicketId(result: Extract<IpcExecuteResult, { kind: 'ok' }>): string | null {
  return result.intent === 'create_ticket' && result.resultId !== undefined
    ? String(result.resultId)
    : null;
}

/** Walks the history, newest first. Null is the empty line below the newest entry. */
export function stepHistory(
  current: number | null,
  direction: 'older' | 'newer',
  count: number,
): number | null {
  if (count === 0) return null;
  if (direction === 'older') return current === null ? 0 : Math.min(current + 1, count - 1);
  return current === null || current === 0 ? null : current - 1;
}
