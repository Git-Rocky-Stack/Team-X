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
  default: {
    autoUpdater: { checkForUpdates, downloadUpdate, quitAndInstall, stagingUserIdPromise: {} },
  },
}));

import { isSafeExternalUrl } from '../security/renderer-boundary.js';

import { createUpdaterService } from './updater.js';

const RELEASES = 'https://github.com/Git-Rocky-Stack/Team-X/releases';
const ON_A_MAC =
  'Team-X cannot install an update by itself on a Mac. Download the disk image for this Mac (arm64 for Apple Silicon, x64 for Intel). Quit Team-X, open the image, and put Team-X into Applications in place of the old one. Your workspaces and settings stay.';

/** What electron-updater answers: it has compared the versions already. */
const answer = (version: string, isUpdateAvailable: boolean) => ({
  isUpdateAvailable,
  updateInfo: { version, releaseNotes: 'Notes', releaseDate: '2026-12-01' },
});

describe('checking for an update in an installed app', () => {
  beforeEach(() => checkForUpdates.mockReset());

  const check = (platform?: NodeJS.Platform) =>
    createUpdaterService({ isDev: false, isTestMode: false, platform }).checkForUpdate();

  it('offers a newer version', async () => {
    checkForUpdates.mockResolvedValue(answer('1.5.0', true));
    await expect(check('win32')).resolves.toEqual({
      status: 'available',
      version: '1.5.0',
      releaseNotes: 'Notes',
      releaseDate: '2026-12-01',
    });
  });

  it.each(['win32', 'linux'] as const)(
    'leaves the installing to Team-X on %s',
    async (platform) => {
      checkForUpdates.mockResolvedValue(answer('1.5.0', true));
      await expect(check(platform)).resolves.not.toHaveProperty('byHand');
    },
  );

  it('says on a Mac what to do, and where the new version is', async () => {
    checkForUpdates.mockResolvedValue(answer('1.5.0', true));
    const { version, byHand } = await check('darwin');
    expect(version).toBe('1.5.0');
    expect(byHand).toEqual({ page: `${RELEASES}/tag/v1.5.0`, steps: ON_A_MAC });
    // The way out of the window lets this address through.
    expect(isSafeExternalUrl(byHand?.page ?? '')).toBe(true);
  });

  it.each([
    '1.5.0/../../../../someone/else',
    '1.5.0?tab=readme',
    '1.5.0#top',
    '1.5.0\n',
    '1.5',
    'latest',
    '',
    undefined,
  ])('leads to the newest release when the version is %j', async (version) => {
    checkForUpdates.mockResolvedValue(answer(version as string, true));
    const { byHand } = await check('darwin');
    expect(byHand?.page).toBe(`${RELEASES}/latest`);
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
    createUpdaterService({
      isDev: false,
      isTestMode: false,
      platform: 'win32',
    }).downloadAndInstall();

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
      // On a Mac Team-X leaves the installing to the person, so not that system here.
      const updater = createUpdaterService({ isDev: false, isTestMode: false, platform: 'win32' });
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

describe('installing an update in an installed app', () => {
  beforeEach(() => {
    downloadUpdate.mockReset().mockResolvedValue([]);
    quitAndInstall.mockReset();
  });

  const install = (platform: NodeJS.Platform) =>
    createUpdaterService({ isDev: false, isTestMode: false, platform }).downloadAndInstall();

  it.each(['win32', 'linux'] as const)('downloads it and starts again on %s', async (platform) => {
    await expect(install(platform)).resolves.toEqual({ initiated: true });
    expect(downloadUpdate).toHaveBeenCalledTimes(1);
    expect(quitAndInstall).toHaveBeenCalledWith(false, true);
  });

  it('downloads nothing on a Mac, and says what to do instead', async () => {
    await expect(install('darwin')).resolves.toEqual({ initiated: false, error: ON_A_MAC });
    expect(downloadUpdate).not.toHaveBeenCalled();
    expect(quitAndInstall).not.toHaveBeenCalled();
  });
});
