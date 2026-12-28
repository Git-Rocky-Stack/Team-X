import type { HfModelCard } from '@team-x/shared-types';

import { DOWNLOAD_STATUS, isUnfinished } from './downloads.js';
import { usePickFolder } from './pick-path.js';

import {
  DetailBody,
  DetailHeader,
  DetailSection,
  Lamp,
  SubviewState,
  Tag,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useActiveDownloads,
  useHfModelCard,
  useLocalRuntimeSettings,
  useStartDownload,
} from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';
import { formatBytes } from '@/lib/format.js';

/** A repository also holds readmes and configs, which have no place in a model folder. */
function modelFiles(card: HfModelCard) {
  return card.siblings.filter((file) => file.rfilename.toLowerCase().endsWith('.gguf'));
}

function RepoFiles({ card, repoId }: { card: HfModelCard; repoId: string }) {
  const settings = useLocalRuntimeSettings();
  const downloads = useActiveDownloads();
  const start = useStartDownload();
  const pickFolder = usePickFolder<string>('Select download folder', (targetFolder, filename) =>
    start.mutate({ repoId, filename, targetFolder }),
  );
  const files = modelFiles(card);

  function download(filename: string) {
    const targetFolder = settings.data?.defaultLibraryFolder;
    if (targetFolder) start.mutate({ repoId, filename, targetFolder });
    else pickFolder.mutate(filename);
  }

  if (files.length === 0) {
    return <SubviewState state="empty" title="No GGUF files in this repository" />;
  }

  return (
    <>
      <FormError error={pickFolder.error ?? start.error} />
      <div className="glass divide-y divide-hairline">
        {files.map(({ rfilename, sizeBytes }) => {
          const active = downloads.data?.find(
            (entry) =>
              entry.repoId === repoId && entry.filename === rfilename && isUnfinished(entry),
          );
          return (
            <div key={rfilename} data-sibling-row={rfilename} className="display-row min-h-12">
              <span className="min-w-0 flex-1 break-all text-body-sm">{rfilename}</span>
              <span className="shrink-0 text-code-sm tabular-nums text-muted-foreground">
                {formatBytes(sizeBytes)}
              </span>
              {active ? (
                <Lamp {...DOWNLOAD_STATUS[active.state]} />
              ) : (
                // Until the settings arrive, "no folder set" and "not known yet" look
                // the same, and asking for a folder would be wrong for one of them.
                <Button
                  variant="outline"
                  size="xs"
                  disabled={start.isPending || pickFolder.isPending || settings.isPending}
                  onClick={() => download(rfilename)}
                >
                  Download
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

interface RepoDetailProps {
  repoId: string | null;
  onClose: () => void;
}

/** One Hugging Face repository and the model files in it. */
export function RepoDetail({ repoId, onClose }: RepoDetailProps) {
  const card = useHfModelCard(repoId);

  return (
    <DetailSheet
      open={repoId !== null}
      onClose={onClose}
      label="Hugging Face repository"
      description="The model files in this repository, ready to download."
    >
      {repoId ? (
        <div className="flex h-full flex-col">
          <DetailHeader
            title={repoId}
            meta={card.data?.license ? <Tag>{card.data.license}</Tag> : null}
            onClose={onClose}
          />
          <DetailBody className={card.data ? undefined : 'flex flex-col'}>
            {card.isError ? (
              <SubviewState
                state="error"
                title="This repository could not be opened"
                description={errorMessage(card.error)}
                action={
                  <Button variant="outline" size="xs" onClick={() => void card.refetch()}>
                    Retry
                  </Button>
                }
              />
            ) : card.data ? (
              <>
                {card.data.description ? (
                  <p className="text-body-sm">{card.data.description}</p>
                ) : null}
                <DetailSection title="Files">
                  <RepoFiles card={card.data} repoId={repoId} />
                </DetailSection>
              </>
            ) : (
              <SubviewState state="loading" title="Opening the repository" />
            )}
          </DetailBody>
        </div>
      ) : null}
    </DetailSheet>
  );
}
