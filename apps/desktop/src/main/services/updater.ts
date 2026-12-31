/**
 * Auto-updater service — user-triggered only.
 *
 * Design invariant #7: zero phone-home. The updater NEVER checks
 * automatically. It only fires when the user clicks "Check for Updates"
 * in Settings, which invokes the `updater.check` IPC channel.
 *
 * Uses `electron-updater` pointed at GitHub Releases. The flow:
 *
 *   1. `checkForUpdate()` — hits the GitHub Releases API for the
 *      configured `owner/repo`, returns version + release notes if
 *      a newer version exists.
 *
 *   2. `downloadAndInstall()` — downloads the update artifact and
 *      triggers `quitAndInstall()` to restart the app with the new
 *      version. The renderer shows a progress bar during download.
 *
 * On macOS only the check works. There electron-updater installs from a zip, and
 * the release has a disk image alone (`electron-builder.yml`), so the person gets
 * the page of the release and puts the new version in place by hand.
 *
 * In dev mode and in test mode, all methods return safe no-ops so
 * the E2E suite and `pnpm dev` never hit the network.
 */

import type { UpdateCheckResult, UpdateInstallResult } from '@team-x/shared-types';

export interface UpdaterService {
  /** Check GitHub Releases for a newer version. */
  checkForUpdate(): Promise<UpdateCheckResult>;
  /** Download the update and install it (app will restart). */
  downloadAndInstall(): Promise<UpdateInstallResult>;
}

export interface UpdaterServiceDeps {
  /** Whether we're in dev mode (skip real update checks). */
  isDev: boolean;
  /** Whether we're in test mode (E2E — skip everything). */
  isTestMode: boolean;
  /** OS platform; defaults to `process.platform`. */
  platform?: NodeJS.Platform;
}

const RELEASES = 'https://github.com/Git-Rocky-Stack/Team-X/releases';

/** Workspaces and settings are not part of the app that is replaced (`app-user-data.ts`). */
const MAC_STEPS =
  'Team-X cannot install an update by itself on a Mac. Download the disk image for this Mac (arm64 for Apple Silicon, x64 for Intel). Quit Team-X, open the image, and put Team-X into Applications in place of the old one. Your workspaces and settings stay.';

/** The version comes from a file on the network, so nothing else gets into the address. */
function releasePage(version: string): string {
  return /^\d+\.\d+\.\d+$/.test(version) ? `${RELEASES}/tag/v${version}` : `${RELEASES}/latest`;
}

/**
 * The default import, on purpose. electron-updater is CommonJS, and Node does
 * not find its `autoUpdater` by name. With `const { autoUpdater } = await
 * import(...)` it was undefined in the running app, so every check ended in an
 * error, through v3.6.0. The package's types do list it by name, so the type
 * check does not catch it. `updater-check.test.ts` does.
 */
async function loadAutoUpdater() {
  const { default: electronUpdater } = await import('electron-updater');
  return electronUpdater.autoUpdater;
}

/**
 * Stands in for the number that electron-updater makes for each copy. The package keeps that
 * number in `.updaterId` in the user data folder and sends it with every check, so that a release
 * can go to a part of the copies first. Team-X has no such releases. All zeros is the same for
 * every copy, and it is always in the first part.
 */
const SAME_FOR_EVERY_COPY = '00000000-0000-0000-0000-000000000000';

/**
 * Create a stub updater for dev/test — never hits the network.
 */
function createNoopUpdater(): UpdaterService {
  return {
    async checkForUpdate(): Promise<UpdateCheckResult> {
      return { status: 'not-available' };
    },
    async downloadAndInstall(): Promise<UpdateInstallResult> {
      return { initiated: false, error: 'Updates not available in development mode' };
    },
  };
}

export function createUpdaterService(deps: UpdaterServiceDeps): UpdaterService {
  if (deps.isDev || deps.isTestMode) {
    return createNoopUpdater();
  }

  const installsByHand = (deps.platform ?? process.platform) === 'darwin';

  // Lazy-import electron-updater to avoid loading it in dev/test where
  // the module may not be rebuilt for the Electron ABI.
  let autoUpdaterReady = false;

  async function ensureAutoUpdater() {
    if (autoUpdaterReady) return;
    try {
      const autoUpdater = await loadAutoUpdater();
      // Never auto-download or auto-install — user-triggered only.
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = false;
      autoUpdater.allowPrerelease = false;
      // Protected, and in brackets so that the type check still sees it go. `requestHeaders` is
      // public, but it only covers the number: the package would make it and write it all the same.
      // biome-ignore lint/complexity/useLiteralKeys: a dot does not reach a protected member.
      autoUpdater['stagingUserIdPromise'].value = Promise.resolve(SAME_FOR_EVERY_COPY);
      autoUpdaterReady = true;
    } catch (err) {
      console.error('[updater] failed to initialize electron-updater:', err);
      throw err;
    }
  }

  return {
    async checkForUpdate(): Promise<UpdateCheckResult> {
      try {
        await ensureAutoUpdater();
        const autoUpdater = await loadAutoUpdater();

        const result = await autoUpdater.checkForUpdates();
        if (!result) {
          return {
            status: 'error',
            error:
              'This copy of Team-X cannot look for updates. Download the newest version by hand.',
          };
        }
        if (!result.isUpdateAvailable) return { status: 'not-available' };

        const info = result.updateInfo;
        const releaseNotes =
          typeof info.releaseNotes === 'string'
            ? info.releaseNotes
            : Array.isArray(info.releaseNotes)
              ? info.releaseNotes.map((n) => (typeof n === 'string' ? n : n.note)).join('\n')
              : undefined;

        return {
          status: 'available',
          version: info.version,
          releaseNotes,
          releaseDate: info.releaseDate,
          ...(installsByHand
            ? { byHand: { page: releasePage(info.version), steps: MAC_STEPS } }
            : {}),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('[updater] check failed:', message);
        return { status: 'error', error: message };
      }
    },

    async downloadAndInstall(): Promise<UpdateInstallResult> {
      if (installsByHand) return { initiated: false, error: MAC_STEPS };
      try {
        await ensureAutoUpdater();
        const autoUpdater = await loadAutoUpdater();

        // Download the update
        await autoUpdater.downloadUpdate();

        // Install and restart
        autoUpdater.quitAndInstall(false, true);

        return { initiated: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('[updater] download/install failed:', message);
        return { initiated: false, error: message };
      }
    },
  };
}
