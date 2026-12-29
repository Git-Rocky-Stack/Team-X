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
});

describe('the notes of a new version', () => {
  const notes = async (releaseNotes: unknown) => {
    checkForUpdates.mockResolvedValue({
      isUpdateAvailable: true,
      updateInfo: { version: '1.5.0', releaseNotes },
    });
    const service = createUpdaterService({ isDev: false, isTestMode: false });
    return (await service.checkForUpdate()).releaseNotes;
  };

  it('reads as text, because GitHub sends HTML and the panel shows it as it is', async () => {
    const html = [
      '<div class="markdown-alert"><p class="title"><svg viewBox="0 0 1 1"><path d="M6 1"></path></svg>Warning</p>',
      '<p>Save your work<br>',
      'first.</p></div>',
      '<h2>Fixed</h2>',
      '<ul>',
      '<li><strong>Keys</strong> are saved &amp; found, see <a href="https://example.com/a">the guide</a>.</li>',
      '<li>Type <code>&lt;name&gt;</code>, not <code>&amp;lt;</code>.</li>',
      '</ul>',
      '<table><thead><tr><th>System</th><th>File</th></tr></thead><tbody><tr><td>Linux</td><td>deb</td></tr></tbody></table>',
      '<pre><code>one',
      '  two</code></pre>',
    ].join('\n');
    await expect(notes(html)).resolves.toBe(
      [
        'Warning',
        '',
        'Save your work',
        'first.',
        '',
        'Fixed',
        '',
        '- Keys are saved & found, see the guide.',
        '- Type <name>, not &lt;.',
        '',
        'System | File',
        'Linux | deb',
        '',
        'one',
        'two',
      ].join('\n'),
    );
  });

  it('leaves plain text alone', async () => {
    await expect(notes('Two lines,\n  a < b & c.')).resolves.toBe('Two lines,\n  a < b & c.');
  });

  it('says nothing when there are none', async () => {
    await expect(notes(null)).resolves.toBeUndefined();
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
        return id === 'electron' ? { app, net: {}, session: {} } : load.call(this, id, ...rest);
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
      const { autoDownload, autoInstallOnAppQuit } = autoUpdater;
      console.log(JSON.stringify({ status, version, error, installed, calls, autoDownload, autoInstallOnAppQuit }));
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
      autoDownload: false,
      autoInstallOnAppQuit: false,
    });
  });
});
