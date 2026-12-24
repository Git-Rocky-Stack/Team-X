import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { followLinks } from './follow-links.js';

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'team-x-links-')));
});
afterEach(() => rm(root, { recursive: true, force: true }));

it.runIf(process.platform === 'win32')('spells out a short 8.3 name', async (test) => {
  await mkdir(join(root, 'secret folder name'));
  await writeFile(join(root, 'secret folder name', 'key.txt'), 'x');
  const short = join(root, 'SECRET~1', 'key.txt');
  // A drive can have short names turned off.
  if (!(await realpath(short).catch(() => null))) return test.skip();

  expect(await followLinks(short)).toBe(join(root, 'secret folder name', 'key.txt'));
  expect(await followLinks(join(root, 'SECRET~1', 'new.txt'))).toBe(
    join(root, 'secret folder name', 'new.txt'),
  );
});

it('keeps a name that only looks like a short one', async () => {
  await writeFile(join(root, 'draft~2.md'), 'x');
  expect(await followLinks(join(root, 'draft~2.md'))).toBe(join(root, 'draft~2.md'));
  expect(await followLinks(join(root, 'new~2.md'))).toBe(join(root, 'new~2.md'));
});
