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

/** What continues a word: "Mike" is not in "Mikey" or "Mike-Ann". */
const WORD = '-_\\p{L}\\p{M}\\p{N}';
/** Only whole words, and none that are part of an email address. */
const NOT_AFTER = `(?<![${WORD}]|\\S@\\S*)`;
const NOT_BEFORE = `(?![${WORD}]|\\S*@)`;

/** A phrase as a pattern: taken literally, with any space between its words. */
const literal = (phrase: string): string =>
  phrase
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+');

/**
 * The command with its ambiguous words replaced by the option chosen for them, and every other word
 * as typed. Words inside another option's name, or inside another part of the command such as a
 * title, are not the ambiguous ones. When it is not clear which words are, the text stays as it is:
 * the id of the option settles the question either way.
 */
export function withChoice(
  question: Extract<IpcParseResult, { kind: 'needs_clarification' }>,
  option: string,
): string {
  const { pending, options = [], ambiguousWords = '' } = question;
  const command = pending.rawText.trim();
  // Longest first, so that a whole name or title is found before the words inside it.
  const phrases = [ambiguousWords, ...options, ...Object.values(pending.entities)]
    .filter((phrase) => phrase.trim().length > 0)
    .sort((a, b) => b.length - a.length)
    .map(literal)
    .join('|');
  const known = new RegExp(`${NOT_AFTER}(?:${phrases})${NOT_BEFORE}`, 'giu');
  const ambiguous = new RegExp(`^${literal(ambiguousWords)}$`, 'iu');
  const [match, ...others] = [...command.matchAll(known)].filter(([words]) =>
    ambiguous.test(words),
  );
  if (match === undefined || others.length > 0) return command;
  return `${command.slice(0, match.index)}${option}${command.slice(match.index + match[0].length)}`;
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
