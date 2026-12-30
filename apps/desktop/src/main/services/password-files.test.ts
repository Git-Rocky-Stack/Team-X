import { describe, expect, it } from 'vitest';

import { holdsPasswords } from './password-files.js';

describe('a file that can hold passwords', () => {
  it.each([
    '.env',
    '.env.local',
    'production.env',
    'PRODUCTION.ENV',
    'production.env.',
    'production.env ',
    '.env.example',
    '.env-backup.txt',
    'app.env.json',
    // A character that nobody sees.
    'production.\u200Benv',
  ])('is %j', (name) => expect(holdsPasswords(name)).toBe(true));

  it.each(['env.txt', 'environment.md', 'open.envelope.txt', 'production_env.txt', 'environment'])(
    'is not %j',
    (name) => expect(holdsPasswords(name)).toBe(false),
  );
});
