import type { WatchFolder, WatchFolderStatus } from '@team-x/shared-types';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useRemoveFolder, useScanFolder, useWatchFolders } from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';
import { formatRelative } from '@/lib/format.js';

const FOLDER_STATUS: Record<WatchFolderStatus, { label: string; tone: LampTone }> = {
  unknown: { label: 'Not checked', tone: 'off' },
  reachable: { label: 'Ready', tone: 'go' },
  unreachable: { label: 'Not found', tone: 'fault' },
};

function FolderRow({ folder }: { folder: WatchFolder }) {
  const scan = useScanFolder();
  const remove = useRemoveFolder();
  const status = FOLDER_STATUS[folder.status];

  return (
    <div data-folder-row={folder.id} className="display-row">
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm">{folder.path}</p>
        <p className="text-caption text-muted-foreground">
          {folder.recursive ? 'Includes subfolders' : 'This folder only'}
          {`, ${folder.lastScanAt ? `scanned ${formatRelative(folder.lastScanAt).toLowerCase()}` : 'never scanned'}`}
        </p>
        {scan.data ? (
          <output className="block text-caption">
            Added {scan.data.addedCount}, removed {scan.data.removedCount}.
          </output>
        ) : null}
        {folder.lastScanError && !scan.error ? (
          <p className="text-caption text-fault">{folder.lastScanError}</p>
        ) : null}
        <FormError error={scan.error ?? remove.error} />
      </div>
      <Lamp label={status.label} tone={status.tone} />
      <div className="flex gap-1">
        <Button
          variant="outline"
          size="xs"
          disabled={scan.isPending}
          onClick={() => scan.mutate(folder.id)}
        >
          {scan.isPending ? 'Rescanning…' : 'Rescan'}
        </Button>
        <ConfirmButton
          label="Stop watching"
          confirmLabel="Remove folder"
          pendingLabel="Removing…"
          pending={remove.isPending}
          onConfirm={() => remove.mutate(folder.id)}
        />
      </div>
    </div>
  );
}

export function WatchedFolders() {
  const folders = useWatchFolders();

  return (
    <Plate
      title="Watched folders"
      note={folders.data?.length ? String(folders.data.length) : undefined}
      bodyClassName="space-y-3"
    >
      {folders.isPending ? (
        <SubviewState state="loading" title="Reading the watched folders" />
      ) : folders.isError ? (
        <SubviewState
          state="error"
          title="The watched folders could not be read"
          description={errorMessage(folders.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void folders.refetch()}>
              Retry
            </Button>
          }
        />
      ) : folders.data.length === 0 ? (
        <SubviewState
          state="empty"
          title="No folders are being watched"
          description="Add one to keep the library in step with its GGUF files."
        />
      ) : (
        <>
          <div className="glass divide-y divide-hairline">
            {folders.data.map((folder) => (
              <FolderRow key={folder.id} folder={folder} />
            ))}
          </div>
          <p className="text-caption text-muted-foreground">
            When you stop watching a folder, the models it added leave the library. The files stay
            on disk.
          </p>
        </>
      )}
    </Plate>
  );
}
