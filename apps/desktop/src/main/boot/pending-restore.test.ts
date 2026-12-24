import { dialog } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';

import { UnfinishedRestoreError, applyPendingRestore } from '../services/backup-restore.js';

import { finishPendingRestore } from './pending-restore.js';

vi.mock('electron', () => ({
  app: { getPath: () => '/user-data' },
  dialog: { showErrorBox: vi.fn() },
}));
vi.mock('../db/paths.js', () => ({ dbPath: () => '/user-data/team-x.sqlite' }));
vi.mock('../services/backup-restore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/backup-restore.js')>()),
  applyPendingRestore: vi.fn(),
}));

const outcome = vi.mocked(applyPendingRestore);
const showErrorBox = vi.mocked(dialog.showErrorBox);

afterEach(() => vi.clearAllMocks());

it('starts with the old data, and says so, when a backup cannot be restored', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  outcome.mockRejectedValue(new Error('The backup is damaged.'));
  await finishPendingRestore();
  expect(showErrorBox).toHaveBeenCalledWith(
    'The backup was not restored',
    expect.stringContaining('Your workspaces are as they were before.'),
  );
});

it('does not start on data that is only half in place', async () => {
  outcome.mockRejectedValue(new UnfinishedRestoreError(new Error('EBUSY')));
  await expect(finishPendingRestore()).rejects.toThrow('start Team-X again');
  expect(showErrorBox).not.toHaveBeenCalled();
});
