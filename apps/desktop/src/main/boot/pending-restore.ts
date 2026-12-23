import { join } from 'node:path';

import { app, dialog } from 'electron';

import { dbPath } from '../db/paths.js';
import { type WorkspacePaths, applyPendingRestore } from '../services/backup-restore.js';

/** Where the live data and the backups are. */
export function workspacePaths(): WorkspacePaths {
  const userData = app.getPath('userData');
  return {
    dbPath: dbPath(),
    companiesBasePath: join(userData, 'companies'),
    backupsDir: join(userData, 'backups'),
  };
}

/**
 * Puts a requested backup in place. Must run before the database opens. A
 * failure changes nothing, so the app goes on starting with the data it had.
 */
export async function finishPendingRestore(): Promise<void> {
  try {
    if (await applyPendingRestore(workspacePaths())) console.log('[main] backup restored');
  } catch (err) {
    console.error('[main] restoring the backup failed:', err);
    dialog.showErrorBox(
      'The backup was not restored',
      `Your workspaces are as they were before.\n\n${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** Quits and starts again. An AppImage has to be started from its own file, not its mount. */
export function restartApp(): void {
  // An end-to-end test starts the app again itself, so it keeps hold of the process.
  if (process.env.NODE_ENV !== 'test') {
    app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE } : undefined);
  }
  // After the reply that asked for this has reached the window.
  setImmediate(() => app.quit());
}
