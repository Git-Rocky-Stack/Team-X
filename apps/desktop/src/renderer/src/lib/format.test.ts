import { describe, expect, it } from 'vitest';

import {
  formatBytes,
  formatCompact,
  formatDate,
  formatDateTime,
  formatDuration,
  formatRelative,
  formatTime,
  formatUsd,
  humanize,
  plural,
} from './format';

const NOW = new Date(2026, 11, 23, 14, 5, 9).getTime();

describe('humanize', () => {
  it.each([
    ['managerSet', 'Manager set'],
    ['agent.wakeup', 'Agent wakeup'],
    ['in_progress', 'In progress'],
    ['teamx-internal', 'Teamx internal'],
    ['', ''],
  ])('writes "%s" as "%s"', (raw, words) => {
    expect(humanize(raw)).toBe(words);
  });
});

describe('plural', () => {
  it('agrees with the count', () => {
    expect(plural(1, 'checkpoint')).toBe('1 checkpoint');
    expect(plural(0, 'checkpoint')).toBe('0 checkpoints');
    expect(plural(2, 'policy', 'policies')).toBe('2 policies');
  });
});

describe('money, counts and sizes', () => {
  it('keeps sub-cent spend visible', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd('0.0042')).toBe('$0.0042');
    expect(formatUsd('12.4')).toBe('$12.40');
  });

  it('compacts large values', () => {
    expect(formatCompact(940)).toBe('940');
    expect(formatCompact(12_400)).toBe('12.4K');
    expect(formatCompact(3_100_000)).toBe('3.1M');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(4_500_000_000)).toBe('4.50 GB');
    expect(formatDuration(840)).toBe('840 ms');
    expect(formatDuration(2_400)).toBe('2.4 s');
  });
});

describe('missing and invalid values', () => {
  it('are words, never dashes', () => {
    const outputs = [
      formatUsd(null),
      formatUsd('not a number'),
      formatCompact(undefined),
      formatBytes(null),
      formatDuration(null),
      formatDate('not a date'),
      formatTime(null),
      formatDateTime(undefined),
      formatRelative(null),
    ];
    for (const output of outputs) expect(output).toMatch(/^[A-Z][a-z]+$/);
    expect(formatDateTime(null, 'Not scheduled')).toBe('Not scheduled');
  });
});

describe('formatRelative', () => {
  it.each([
    [5_000, 'Just now'],
    [4 * 60_000, '4m ago'],
    [3 * 3_600_000, '3h ago'],
    [12 * 86_400_000, '12d ago'],
  ])('%d ms back reads "%s"', (elapsed, text) => {
    expect(formatRelative(NOW - elapsed, 'Never', NOW)).toBe(text);
  });

  it('never reports the future as elapsed time', () => {
    expect(formatRelative(NOW + 60_000, 'Never', NOW)).toBe('Just now');
  });

  it('accepts ISO strings and epoch milliseconds alike', () => {
    const iso = new Date(NOW - 4 * 60_000).toISOString();
    expect(formatRelative(iso, 'Never', NOW)).toBe('4m ago');
  });
});
