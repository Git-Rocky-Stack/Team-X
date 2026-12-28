import { describe, expect, it } from 'vitest';

import {
  normalizeTheme,
  slugTakenError,
  suggestSlug,
  validateWorkspace,
} from './workspace-rules.js';

describe('suggestSlug', () => {
  it('turns a name into a slug', () => {
    expect(suggestSlug('  Dynasty X, Inc. ')).toBe('dynasty-x-inc');
  });

  it('never suggests a slug the form would then refuse', () => {
    const long = suggestSlug(`${'a'.repeat(62)} studio`);
    expect(long).toBe('a'.repeat(62));
    expect(validateWorkspace('Name', long)).toBeNull();
  });
});

describe('validateWorkspace', () => {
  it('accepts a name and slug the main process accepts', () => {
    expect(validateWorkspace('Dynasty-X', 'dynasty-x')).toBeNull();
    expect(validateWorkspace('n'.repeat(120), 'a'.repeat(63))).toBeNull();
  });

  it.each(['', '-lead', 'Upper', 'a b', 'a'.repeat(64)])('refuses the slug "%s"', (slug) => {
    expect(validateWorkspace('Name', slug)).toMatchObject({ name: null, slug: expect.any(String) });
  });

  it('refuses a blank or overlong name', () => {
    expect(validateWorkspace('   ', 'ok')?.name).toBe('Name is required.');
    expect(validateWorkspace('n'.repeat(121), 'ok')?.name).toMatch(/120 characters/);
  });
});

describe('slugTakenError', () => {
  it('recognises the message for a taken slug', () => {
    expect(slugTakenError('[ipc] companies.create: slug "acme" is already in use')).toMatch(
      /already exists/,
    );
    expect(slugTakenError('The database is locked')).toBeNull();
  });
});

describe('normalizeTheme', () => {
  it('treats anything but light as dark', () => {
    expect(normalizeTheme('light')).toBe('light');
    expect(normalizeTheme('sepia')).toBe('dark');
    expect(normalizeTheme(undefined)).toBe('dark');
  });
});
