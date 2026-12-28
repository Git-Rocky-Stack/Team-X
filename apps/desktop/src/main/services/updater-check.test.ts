import { beforeEach, describe, expect, it, vi } from 'vitest';

const { checkForUpdates } = vi.hoisted(() => ({ checkForUpdates: vi.fn() }));
vi.mock('electron-updater', () => ({ autoUpdater: { checkForUpdates } }));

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
});
