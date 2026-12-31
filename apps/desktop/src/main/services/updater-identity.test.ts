import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const RELEASES = 'https://github.com/Git-Rocky-Stack/Team-X/releases';
const STORE = 'https://release-assets.githubusercontent.com';
/** What a copy of v3.7.0 left in its data folder. */
const OLD_NUMBER = '1c7bb8d0-5f3e-5a5c-9d0b-3a3f6a1f0c11';

interface Sent {
  url: string;
  headers: Record<string, string>;
}

/**
 * What the real electron-updater sends to GitHub, and what it writes. It makes a number for each
 * copy, keeps it in `.updaterId`, and sends it with every check. A version of the package that no
 * longer lets Team-X replace that number, or that sends anything new, fails here.
 */
describe('what an update tells about the copy that asks', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'team-x-updater-'));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  /** Two checks and a download, by a copy that has a data folder of its own. */
  async function update(system: string, copy: string, leftover?: string) {
    const own = join(folder, copy);
    const numberFile = join(own, 'user-data', '.updaterId');
    mkdirSync(join(own, 'user-data'), { recursive: true });
    if (leftover) writeFileSync(numberFile, leftover);
    const { stdout } = await run(process.execPath, [
      '--experimental-strip-types',
      '--no-warnings',
      fileURLToPath(new URL('../test-utils/updater-requests.ts', import.meta.url)),
      new URL('./updater.ts', import.meta.url).href,
      system,
      own,
    ]);
    const { checks, checked, installed, requests } = JSON.parse(stdout) as {
      checks: { status: string }[];
      checked: number;
      installed: { initiated: boolean };
      requests: Sent[];
    };
    return {
      statuses: checks.map(({ status }) => status),
      installed: installed.initiated,
      check: requests.slice(0, checked),
      download: requests.slice(checked),
      numberFile: existsSync(numberFile) ? readFileSync(numberFile, 'utf8') : null,
    };
  }

  const urls = (sent: Sent[]) => sent.map(({ url }) => url);
  /** Every header there is, once. A range is a place in a file that all copies have. */
  const headers = (sent: Sent[]) => {
    const all = sent.flatMap((request) => Object.entries(request.headers));
    const lines = all
      .filter(([name]) => name !== 'range')
      .map(([name, value]) => `${name}: ${value}`);
    return [...new Set(lines.map((line) => line.toLowerCase()))].sort();
  };

  const win = 'v9.9.9/Team-X-9.9.9-Setup-x64.exe';
  const appImage = 'v9.9.9/Team-X-9.9.9-x86_64.AppImage';
  const deb = 'v9.9.9/Team-X-9.9.9-amd64.deb';
  const github = (file: string) => `${RELEASES}/download/${file}`;
  const store = (file: string) => `${STORE}/${file.slice('v9.9.9/'.length)}`;

  it.each([
    {
      system: 'win32',
      list: 'latest.yml',
      // The version that is there shows in the second address. No copy shows.
      files: [
        github(`${win}.blockmap`),
        github('v3.7.0/Team-X-3.7.0-Setup-x64.exe.blockmap'),
        github(win),
        store(win),
      ],
    },
    {
      system: 'linux AppImage',
      list: expect.stringMatching(/^latest-linux(-\w+)?\.yml$/),
      files: [github(appImage), store(appImage), github(appImage), store(appImage)],
    },
    {
      system: 'linux deb',
      list: expect.stringMatching(/^latest-linux(-\w+)?\.yml$/),
      files: [github(deb), store(deb)],
    },
    // On a Mac Team-X leaves the download to the person.
    { system: 'darwin', list: 'latest-mac.yml', files: [] },
  ])('is the same for every copy on $system', async ({ system, list, files }) => {
    const [first, second] = await Promise.all([
      update(system, 'first'),
      update(system, 'second', OLD_NUMBER),
    ]);

    expect(first.statuses).toEqual(['available', 'available']);
    expect(first.installed).toBe(system !== 'darwin');
    expect(second.check).toEqual(first.check);
    expect(second.download).toEqual(first.download);

    const [feed, latest, listed, ...again] = urls(first.check);
    expect([feed, latest]).toEqual([`${RELEASES}.atom`, `${RELEASES}/latest`]);
    expect(listed?.replace(github('v9.9.9/'), '')).toEqual(list);
    expect(again).toEqual([feed, latest, listed]);
    expect(headers(first.check)).toEqual([
      'accept: application/json',
      'accept: application/xml, application/atom+xml, text/xml, */*',
      'cache-control: no-cache',
      'user-agent: electron-builder',
      'x-user-staging-id: 00000000-0000-0000-0000-000000000000',
    ]);

    expect(urls(first.download)).toEqual(files);
    expect(headers(first.download)).toEqual(
      files.length === 0
        ? []
        : ['accept: */*', 'cache-control: no-cache', 'user-agent: electron-builder'],
    );

    // No number is made, and one that is there is neither read nor changed.
    expect(first.numberFile).toBeNull();
    expect(second.numberFile).toBe(OLD_NUMBER);
  });
});
