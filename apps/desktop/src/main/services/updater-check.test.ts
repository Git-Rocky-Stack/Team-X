import { beforeEach, describe, expect, it, vi } from 'vitest';

const { checkForUpdates, downloadUpdate, quitAndInstall } = vi.hoisted(() => ({
  checkForUpdates: vi.fn(),
  downloadUpdate: vi.fn(),
  quitAndInstall: vi.fn(),
}));
vi.mock('electron-updater', () => ({
  autoUpdater: { checkForUpdates, downloadUpdate, quitAndInstall },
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
