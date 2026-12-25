import { join } from 'node:path';

import { app, dialog } from 'electron';

import { createDb } from '../db/client.js';
import { newestMigrationTime, runMigrations } from '../db/migrate.js';
import { dbPath } from '../db/paths.js';
import {
  type AppMigrations,
  UnfinishedRestoreError,
  type WorkspacePaths,
  applyPendingRestore,
} from '../services/backup-restore.js';

import { resolveMigrationsFolder } from './paths.js';
import { relaunchAfterExit } from './relaunch.js';

/** Where the live data and the backups are. */
export function workspacePaths(): WorkspacePaths {
  const userData = app.getPath('userData');
  return {
    dbPath: dbPath(),
    companiesBasePath: join(userData, 'companies'),
    backupsDir: join(userData, 'backups'),
  };
}

const migrations: AppMigrations = {
  newest: () => newestMigrationTime(resolveMigrationsFolder()),
  run(dbFile) {
    const { db, raw } = createDb(dbFile);
    try {
      runMigrations(db, resolveMigrationsFolder());
    } finally {
      // The last connection to close also takes the write-ahead log into the file.
      raw.close();
    }
  },
};

/**
 * Puts a requested backup in place. Must run before the database opens. A
 * failure changes nothing, so the app goes on starting with the data it had.
 * Rejects while the next start could still change that data: then the app must
 * not start.
 */
export async function finishPendingRestore(): Promise<void> {
  try {
    if (await applyPendingRestore(workspacePaths(), migrations)) {
      console.log('[main] backup restored');
    }
  } catch (err) {
    if (err instanceof UnfinishedRestoreError) throw err;
    console.error('[main] restoring the backup failed:', err);
    dialog.showErrorBox(
      'The backup was not restored',
      `Your workspaces are as they were before.\n\n${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** Quits and starts again. */
export function restartApp(): void {
  // An end-to-end test starts the app again itself, so it keeps hold of the process.
  if (process.env.NODE_ENV !== 'test') relaunchAfterExit();
  // After the reply that asked for this has reached the window.
  setImmediate(() => app.quit());
}
