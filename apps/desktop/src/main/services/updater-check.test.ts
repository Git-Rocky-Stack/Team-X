import { spawnSync } from 'node:child_process';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { checkForUpdates, downloadUpdate, quitAndInstall } = vi.hoisted(() => ({
  checkForUpdates: vi.fn(),
  downloadUpdate: vi.fn(),
  quitAndInstall: vi.fn(),
}));
/**
 * The shape Node gives the real package: `autoUpdater` on `default` alone, not
 * by name. A stand-in that offered it by name hid that every check ended in an
 * error.
 */
vi.mock('electron-updater', () => ({
  default: { autoUpdater: { checkForUpdates, downloadUpdate, quitAndInstall } },
}));

import { createUpdaterService } from './updater.js';

/** What electron-updater answers: it has compared the versions already. */
const answer = (version: string, isUpdateAvailable: boolean) => ({
  isUpdateAvailable,
  updateInfo: { version, releaseNotes: 'Notes', releaseDate: '2026-12-01' },
});

describe('checking for an update in an installed app', () => {
  beforeEach(() => checkForUpdates.mockReset());

  const check = () => createUpdaterService({ isDev: false, isTestMode: false }).checkForUpdate();

  it('offers a newer version', async () => {
    checkForUpdates.mockResolvedValue(answer('1.5.0', true));
    await expect(check()).resolves.toEqual({
      status: 'available',
      version: '1.5.0',
      releaseNotes: 'Notes',
      releaseDate: '2026-12-01',
    });
  });

  it('does not offer an older version as an update', async () => {
    checkForUpdates.mockResolvedValue(answer('1.3.0', false));
    await expect(check()).resolves.toEqual({ status: 'not-available' });
  });

  it('does not say "up to date" when this copy cannot look', async () => {
    // What electron-updater answers for an unpacked AppImage, for example.
    checkForUpdates.mockResolvedValue(null);
    await expect(check()).resolves.toEqual({
      status: 'error',
      error: 'This copy of Team-X cannot look for updates. Download the newest version by hand.',
    });
  });
});

describe('installing an update in an installed app', () => {
  beforeEach(() => {
    downloadUpdate.mockReset();
    quitAndInstall.mockReset();
  });

  const install = () =>
    createUpdaterService({ isDev: false, isTestMode: false }).downloadAndInstall();

  it('downloads first, then installs and starts again', async () => {
    const steps: string[] = [];
    downloadUpdate.mockImplementation(async () => steps.push('download'));
    quitAndInstall.mockImplementation(() => steps.push('install'));
    await expect(install()).resolves.toEqual({ initiated: true });
    expect(steps).toEqual(['download', 'install']);
    // Not silent, and Team-X opens again afterwards.
    expect(quitAndInstall).toHaveBeenCalledWith(false, true);
  });

  it('installs nothing when the download fails', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
    downloadUpdate.mockRejectedValue(new Error('no connection'));
    await expect(install()).resolves.toEqual({ initiated: false, error: 'no connection' });
    expect(quitAndInstall).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('[updater] download/install failed:', 'no connection');
    log.mockRestore();
  });
});

describe('with the real electron-updater', () => {
  // The stand-in above cannot notice when the package has another shape. So one
  // check runs in a plain Node process, as the built app does. Only Electron and
  // the two calls that would use the network or an installer are replaced.
  it('finds the updater, asks it, and hands the work to it', () => {
    const script = `
      import Module, { createRequire } from 'node:module';
      const url = process.argv[1];
      const app = {
        isPackaged: true, whenReady: async () => {}, getVersion: () => '1.0.0', getName: () => 'try',
        getPath: () => '.', getAppPath: () => '.', on() {}, once() {}, quit() {},
      };
      const load = Module._load;
      Module._load = function (id, ...rest) {
        return id === 'electron' ? { app, net: {}, session: {}, autoUpdater: { on() {} } } : load.call(this, id, ...rest);
      };
      const { AppUpdater, autoUpdater } = createRequire(url)('electron-updater');
      const calls = [];
      AppUpdater.prototype.checkForUpdates = async function () {
        calls.push('check');
        return { isUpdateAvailable: true, updateInfo: { version: '9.9.9' } };
      };
      autoUpdater.downloadUpdate = async () => { calls.push('download'); };
      autoUpdater.quitAndInstall = () => { calls.push('install'); };
      const { createUpdaterService } = await import(url);
      const updater = createUpdaterService({ isDev: false, isTestMode: false });
      const { status, version, error } = await updater.checkForUpdate();
      const installed = await updater.downloadAndInstall();
      const { autoDownload, autoInstallOnAppQuit, allowPrerelease } = autoUpdater;
      const set = { autoDownload, autoInstallOnAppQuit, allowPrerelease };
      console.log(JSON.stringify({ status, version, error, installed, calls, set }));
      process.exit(0);
    `;
    const run = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--no-warnings',
        '--input-type=module',
        '--eval',
        script,
        new URL('./updater.ts', import.meta.url).href,
      ],
      { encoding: 'utf8' },
    );

    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({
      status: 'available',
      version: '9.9.9',
      installed: { initiated: true },
      calls: ['check', 'download', 'install'],
      set: { autoDownload: false, autoInstallOnAppQuit: false, allowPrerelease: false },
    });
  });
});
