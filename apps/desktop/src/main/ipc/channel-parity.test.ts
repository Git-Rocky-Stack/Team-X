/**
 * Every advertised IPC channel must actually be answered, and every answered
 * channel must actually be torn down.
 *
 * The bridge is described in three places that can drift apart silently:
 *
 *   1. `preload/api.ts`: CHANNELS, what the renderer is allowed to call
 *   2. `ipc/register.ts`: REQUEST_CHANNELS, what `unregisterIpc()` tears down
 *   3. the handler that answers: HANDLER_CHANNELS, or an `<ipc>.handle('...')`
 *      somewhere in `src/main`
 *
 * A channel in the first but not the third compiles, passes every unit test,
 * and fails only when somebody clicks the control that calls it. The preload
 * and the `handle` calls are read as source, because the ones in `index.ts`
 * and `boot/` cannot be mounted without starting the whole main process.
 *
 * `teardown.test.ts` proves the same for the modular registrars by mounting
 * them and running the real teardown.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import { HANDLER_CHANNELS, REQUEST_CHANNELS } from './register.js';

vi.mock('electron', () => ({ ipcMain: {}, BrowserWindow: {} }));

const here = dirname(fileURLToPath(import.meta.url));
const mainDir = join(here, '..');
const preloadSrc = readFileSync(join(here, '..', '..', 'preload', 'api.ts'), 'utf8');
const contractDir = join(
  here,
  '..',
  '..',
  '..',
  '..',
  '..',
  'packages',
  'shared-types',
  'src',
  'ipc',
);

/** Without comments: an apostrophe in prose would pair up with the next real quote. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function mainSources(): string {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name)) {
        out.push(readFileSync(full, 'utf8'));
      }
    }
  };
  walk(mainDir);
  return out.join('\n');
}

const mainSrc = mainSources();

/** Channel string values from the preload CHANNELS table. */
function preloadChannels(): string[] {
  const start = preloadSrc.indexOf('const CHANNELS = {');
  expect(start, 'CHANNELS declaration not found in preload/api.ts').toBeGreaterThan(-1);
  const end = preloadSrc.indexOf('} as const;', start);
  expect(end, 'CHANNELS is not terminated by `} as const;`').toBeGreaterThan(start);
  const block = stripComments(preloadSrc.slice(start, end));
  return [...block.matchAll(/:\s*'([^']+)'/g)].map((m) => m[1] ?? '');
}

/** Channel keys of `IpcContract`, declared across `shared-types/src/ipc/contract-*.ts`. */
function contractChannels(): string[] {
  return readdirSync(contractDir)
    .filter((name) => /^contract-.+\.ts$/.test(name))
    .flatMap((name) => {
      const src = stripComments(readFileSync(join(contractDir, name), 'utf8'));
      return [...src.matchAll(/^ {2}'([^']+)': \{/gm)].map((m) => m[1] ?? '');
    });
}

/** Channels that `IpcHandlers` answers, or any `<x>.handle('channel', ...)` under src/main. */
function answeredChannels(): Set<string> {
  const inline = [...mainSrc.matchAll(/\b\w+\.handle\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
  return new Set([...HANDLER_CHANNELS, ...inline]);
}

/** `namespace.action` — what every channel in this app is named. */
const CHANNEL_SHAPE = /^[a-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)+$/;

describe('IPC channel parity', () => {
  it('extracts channel-shaped strings, not corrupted prose', () => {
    // Every assertion below is only as good as these lists.
    for (const [label, list] of [
      ['REQUEST_CHANNELS', REQUEST_CHANNELS],
      ['preload CHANNELS', preloadChannels()],
      ['answered channels', [...answeredChannels()]],
    ] as const) {
      const malformed = list.filter((c) => !CHANNEL_SHAPE.test(c));
      expect(malformed, `${label} extraction produced non-channel strings`).toEqual([]);
      expect(list.length, `${label} extraction produced nothing`).toBeGreaterThan(50);
    }
  });

  it('registers a handler for every channel in REQUEST_CHANNELS', () => {
    const handled = answeredChannels();
    const missing = REQUEST_CHANNELS.filter((c) => !handled.has(c));
    expect(missing, 'declared for teardown but nothing answers them').toEqual([]);
  });

  /**
   * Push channels, not request channels. `events.dashboard` is main → renderer:
   * the main process calls `webContents.send` and the renderer subscribes with
   * `on`. There is no `handle` to find, and requiring one would be wrong.
   */
  const PUSH_ONLY = new Set(['events.dashboard']);

  it('backs every request-shaped preload channel with a real handler', () => {
    const handled = answeredChannels();
    const dead = preloadChannels().filter((c) => !PUSH_ONLY.has(c) && !handled.has(c));
    expect(dead, 'advertised to the renderer but nothing answers them').toEqual([]);
  });

  it('declares every renderer-callable channel for teardown', () => {
    const declared = new Set(REQUEST_CHANNELS);
    const leaked = preloadChannels().filter((c) => !PUSH_ONLY.has(c) && !declared.has(c));
    expect(leaked, 'callable by the renderer but unregisterIpc() will leak them').toEqual([]);
  });

  it('lists no channel twice', () => {
    const seen = new Set<string>();
    const duplicates = REQUEST_CHANNELS.filter((c) => seen.size === seen.add(c).size);
    expect(duplicates, 'REQUEST_CHANNELS lists these more than once').toEqual([]);
  });

  /**
   * The fourth description of the bridge is the typed contract in
   * `@team-x/shared-types` (audit 2026-10-07 P1-7). Every `IpcContract` channel
   * must be callable through the preload, and every request channel the preload
   * advertises must be typed there, except the namespaces typed by their own
   * contracts: `localGguf.*` (`LocalGgufApi`) and the native `system.*` dialogs.
   */
  it('agrees with the shared-types IpcContract in both directions', () => {
    const contract = contractChannels();
    expect(contract.length).toBeGreaterThan(150);
    expect(contract.every((c) => CHANNEL_SHAPE.test(c))).toBe(true);
    expect(new Set(contract).size, 'a channel is declared in both contract halves').toBe(
      contract.length,
    );

    const preload = new Set(preloadChannels());
    expect(
      contract.filter((c) => !preload.has(c)),
      'typed in IpcContract but the renderer cannot call them',
    ).toEqual([]);

    const typed = new Set(contract);
    const OWN_CONTRACT = /^(localGguf|system)\./;
    expect(
      [...preload].filter((c) => !PUSH_ONLY.has(c) && !OWN_CONTRACT.test(c) && !typed.has(c)),
      'callable by the renderer but missing from IpcContract',
    ).toEqual([]);
  });
});
