import type { DownloadProgress } from '@team-x/shared-types';

import { Lamp, type LampTone, Meter, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useActiveDownloads,
  useCancelDownload,
  usePauseDownload,
  useResumeDownload,
} from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';
import { formatBytes } from '@/lib/format.js';

export const DOWNLOAD_STATUS: Record<DownloadProgress['state'], { label: string; tone: LampTone }> =
  {
    pending: { label: 'Queued', tone: 'off' },
    downloading: { label: 'Downloading', tone: 'live' },
    paused: { label: 'Paused', tone: 'hold' },
    completed: { label: 'Done', tone: 'go' },
    cancelled: { label: 'Cancelled', tone: 'off' },
    failed: { label: 'Failed', tone: 'fault' },
  };

/** Holds its place in the queue: running, waiting or paused. */
export function isUnfinished(download: DownloadProgress): boolean {
  return ['pending', 'downloading', 'paused'].includes(download.state);
}

/** Share received, or null when the server never said how big the file is. */
function fraction({ bytesReceived, bytesTotal }: DownloadProgress): number | null {
  return bytesTotal > 0 ? Math.min(1, bytesReceived / bytesTotal) : null;
}

function DownloadRow({ download }: { download: DownloadProgress }) {
  const pause = usePauseDownload();
  const resume = useResumeDownload();
  const cancel = useCancelDownload();

  const status = DOWNLOAD_STATUS[download.state];
  const canPause = download.state === 'downloading' || download.state === 'pending';
  const canResume = download.state === 'paused' || download.state === 'failed';
  const canCancel = canPause || canResume;
  const received = fraction(download);

  return (
    <li data-download-row={download.handleId} className="tray space-y-2 px-4 py-3">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-strong">{download.filename}</p>
          <p className="truncate text-caption text-muted-foreground">{download.repoId}</p>
        </div>
        <Lamp label={status.label} tone={status.tone} />
        <div className="flex gap-1">
          {canPause ? (
            <Button
              variant="outline"
              size="xs"
              disabled={pause.isPending}
              onClick={() => pause.mutate(download.handleId)}
            >
              Pause
            </Button>
          ) : null}
          {canResume ? (
            <Button
              variant="outline"
              size="xs"
              disabled={resume.isPending}
              onClick={() => resume.mutate(download.handleId)}
            >
              {download.state === 'failed' ? 'Retry' : 'Resume'}
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              variant="outline"
              size="xs"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(download.handleId)}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-4">
        {received === null ? null : (
          <Meter
            className="flex-1"
            variant="progress"
            segments={48}
            label={`${download.filename} progress`}
            value={received}
          />
        )}
        <span className="text-code-sm tabular-nums text-muted-foreground">
          {received === null
            ? `${formatBytes(download.bytesReceived)} so far, total size unknown`
            : `${Math.round(received * 100)}% of ${formatBytes(download.bytesTotal)}`}
        </span>
      </div>

      {download.state === 'paused' ? (
        <p className="text-caption text-muted-foreground">Resuming continues from here.</p>
      ) : null}
      {download.errorMessage ? (
        <p className="text-caption text-fault">{download.errorMessage}</p>
      ) : null}
      <FormError error={pause.error ?? resume.error ?? cancel.error} />
    </li>
  );
}

export function Downloads() {
  const downloads = useActiveDownloads();

  return (
    <Plate title="Downloads">
      {downloads.isPending ? (
        <SubviewState state="loading" title="Reading the downloads" />
      ) : downloads.isError ? (
        <SubviewState
          state="error"
          title="The downloads could not be read"
          description={errorMessage(downloads.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void downloads.refetch()}>
              Retry
            </Button>
          }
        />
      ) : downloads.data.length === 0 ? (
        <SubviewState
          state="empty"
          title="Nothing is downloading"
          description="Open a search result above and pick a file."
        />
      ) : (
        <ul className="space-y-2">
          {downloads.data.map((download) => (
            <DownloadRow key={download.handleId} download={download} />
          ))}
        </ul>
      )}
    </Plate>
  );
}
