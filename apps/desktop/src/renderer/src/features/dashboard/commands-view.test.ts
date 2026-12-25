import type { IpcCommandHistoryEntry } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { commandActorLabel, sortByNewestFirst, truncateText } from './commands-view-helpers.js';

function makeEntry(id: string, executedAt: string): IpcCommandHistoryEntry {
  return {
    id,
    text: `cmd-${id}`,
    intent: 'check_status',
    entities: {},
    executedAt,
    outcome: 'ok',
    companyId: 'co-1',
    actorId: 'user',
  };
}

describe('sortByNewestFirst', () => {
  it('returns newest-first order regardless of input order', () => {
    const older = makeEntry('a', '2026-04-10T10:00:00.000Z');
    const middle = makeEntry('b', '2026-04-12T10:00:00.000Z');
    const newest = makeEntry('c', '2026-04-13T10:00:00.000Z');

    const sorted = sortByNewestFirst([older, newest, middle]);
    expect(sorted.map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  it('does not mutate the input array', () => {
    const entries = [
      makeEntry('a', '2026-04-10T10:00:00.000Z'),
      makeEntry('b', '2026-04-13T10:00:00.000Z'),
    ];
    const original = entries.map((r) => r.id);
    sortByNewestFirst(entries);
    expect(entries.map((r) => r.id)).toEqual(original);
  });

  it('returns an empty array for empty input (empty-state upstream)', () => {
    expect(sortByNewestFirst([])).toEqual([]);
  });
});

describe('truncateText', () => {
  it('returns the trimmed string unchanged when it fits', () => {
    expect(truncateText('hire a senior engineer')).toBe('hire a senior engineer');
    expect(truncateText('  padded  ')).toBe('padded');
  });

  it('truncates long strings with ellipsis', () => {
    const long = 'a'.repeat(100);
    const result = truncateText(long, 80);
    expect(result).toHaveLength(80);
    expect(result.endsWith('…')).toBe(true);
  });

  it('handles undefined / empty safely', () => {
    expect(truncateText(undefined)).toBe('');
    expect(truncateText('')).toBe('');
  });
});

describe('commandActorLabel', () => {
  // Palette commands record actor 'user'; Copilot insight actions record
  // 'copilot'. Only the first was labelled — the second showed the raw id.
  const employees = [{ id: 'emp-iris', name: 'Iris' }];

  it('labels the operator the way the audit log does', () => {
    expect(commandActorLabel('user', employees)).toBe('You');
  });

  it('labels Copilot-issued commands', () => {
    expect(commandActorLabel('copilot', employees)).toBe('Copilot');
  });

  it('names an employee actor and keeps an unknown id traceable', () => {
    expect(commandActorLabel('emp-iris', employees)).toBe('Iris');
    expect(commandActorLabel('emp-gone', employees)).toBe('emp-gone');
  });
});
