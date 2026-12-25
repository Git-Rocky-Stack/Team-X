import { join } from 'node:path';

import { app, dialog } from 'electron';

import { createDb } from '../db/client.js';
import { newestMigrationTime, runMigrations } from '../db/migrate.js';
import { dbPath } from '../db/paths.js';
import {
  type AppMigrations,
  type MissingFile,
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

/** As many as fit in a message box. */
const MAX_NAMED_FILES = 10;

/** The restore went well, but the person has to know what it could not bring back. */
function tellWhatIsMissing(files: readonly MissingFile[]): void {
  const names = files.slice(0, MAX_NAMED_FILES).map((file) => `${file.slug}: ${file.path}`);
  if (files.length > names.length) names.push(`and ${files.length - names.length} more`);
  dialog.showErrorBox(
    `The backup was restored without ${files.length} ${files.length === 1 ? 'file' : 'files'}`,
    `The backup lists these files but does not hold them, and they are not on this computer either:\n\n${names.join('\n')}`,
  );
}

/**
 * Puts a requested backup in place. Must run before the database opens. A
 * failure changes nothing, so the app goes on starting with the data it had.
 * Rejects while the next start could still change that data: then the app must
 * not start.
 */
export async function finishPendingRestore(): Promise<void> {
  try {
    const missing: MissingFile[] = [];
    if (await applyPendingRestore(workspacePaths(), migrations, (file) => missing.push(file))) {
      console.log('[main] backup restored');
    }
    if (missing.length > 0) tellWhatIsMissing(missing);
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
