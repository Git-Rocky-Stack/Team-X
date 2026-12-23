import { useState } from 'react';

import { Loaded } from './settings-plate.js';

import { Glass, Lamp, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useBackupList,
  useCreateBackup,
  useDeleteBackup,
  useRestoreBackup,
} from '@/hooks/use-backup.js';
import { formatBytes, formatDateTime } from '@/lib/format.js';

const RECENT_COUNT = 5;

export function BackupSection() {
  const backupsQuery = useBackupList();
  const createBackup = useCreateBackup();
  const restoreBackup = useRestoreBackup();
  const deleteBackup = useDeleteBackup();
  const [showAll, setShowAll] = useState(false);
  const total = backupsQuery.data?.length ?? 0;

  return (
    <Plate
      title="Backup and restore"
      action={
        <>
          {createBackup.isSuccess ? <Lamp label="Backup made" tone="go" /> : null}
          <Button
            size="xs"
            onClick={() => createBackup.mutate(undefined)}
            disabled={createBackup.isPending}
          >
            {createBackup.isPending ? 'Backing up…' : 'Create backup'}
          </Button>
        </>
      }
      bodyClassName="space-y-3"
    >
      <p className="max-w-[72ch] text-body-sm text-muted-foreground">
        A backup holds every workspace and its files. Restoring one replaces everything here and
        restarts Team-X.
      </p>
      {restoreBackup.isSuccess ? (
        <p className="text-body-sm text-hold">Restarting Team-X to put the backup in place.</p>
      ) : null}
      <FormError error={createBackup.error ?? restoreBackup.error ?? deleteBackup.error} />
      <Loaded query={backupsQuery} what="backups">
        {(backups) =>
          backups.length === 0 ? (
            <SubviewState state="empty" title="No backups yet" />
          ) : (
            <Glass className="overflow-x-auto p-0">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Made</th>
                    <th className="num">Vault files</th>
                    <th className="num">Size</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(showAll ? backups : backups.slice(0, RECENT_COUNT)).map((backup) => (
                    <tr key={backup.path} title={backup.filename}>
                      <td>{formatDateTime(backup.createdAt)}</td>
                      <td className="num">{backup.manifest?.fileCount ?? 'Unknown'}</td>
                      <td className="num">{formatBytes(backup.sizeBytes)}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <ConfirmButton
                            label="Restore"
                            confirmLabel="Replace and restart"
                            pendingLabel="Restoring…"
                            pending={
                              restoreBackup.isPending && restoreBackup.variables === backup.path
                            }
                            onConfirm={() => restoreBackup.mutate(backup.path)}
                          />
                          <ConfirmButton
                            label="Delete"
                            confirmLabel="Delete backup"
                            pendingLabel="Deleting…"
                            pending={
                              deleteBackup.isPending && deleteBackup.variables === backup.path
                            }
                            onConfirm={() => deleteBackup.mutate(backup.path)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Glass>
          )
        }
      </Loaded>
      {total > RECENT_COUNT ? (
        <Button size="xs" variant="ghost" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show the latest only' : `Show all ${total}`}
        </Button>
      ) : null}
    </Plate>
  );
}
