import type { VaultFile } from '@team-x/shared-types';
import { useState } from 'react';

import { FileDetail } from './file-detail.js';
import { fileTypeLabel } from './file-type.js';
import { useUploadFiles } from './use-upload-files.js';

import { Glass, Plate, SubviewState, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { useVaultFiles, useVaultSearch, useVaultStats } from '@/hooks/use-vault.js';
import { errorMessage } from '@/lib/errors.js';
import { formatBytes, formatDateTime, plural } from '@/lib/format.js';

const TITLE = 'File Vault';

export function VaultView({ companyId }: { companyId: string | null }) {
  if (!companyId) {
    return (
      <div className="rack">
        <ViewHeader title={TITLE} />
        <ViewState
          state="empty"
          title="No workspace selected"
          description="Choose a workspace to see its files."
        />
      </div>
    );
  }
  return <CompanyVault key={companyId} companyId={companyId} />;
}

function CompanyVault({ companyId }: { companyId: string }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [openFileId, setOpenFileId] = useState<string | null>(null);
  const files = useVaultFiles(companyId);
  const search = useVaultSearch(companyId, searchQuery);
  const { data: stats } = useVaultStats(companyId);
  const upload = useUploadFiles(companyId);
  // Agents, imports and restored backups write files too.

  const isSearching = searchQuery.trim() !== '';
  const matches = new Set(search.data?.map((file) => file.id));
  const shown = (files.data ?? []).filter((file) => !isSearching || matches.has(file.id));
  const openFile = files.data?.find((file) => file.id === openFileId);

  function fileList() {
    if (files.isPending) return <SubviewState state="loading" title="Loading files" />;
    if (files.isError) {
      return (
        <SubviewState
          state="error"
          title="The files could not be loaded"
          description={errorMessage(files.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void files.refetch()}>
              Retry
            </Button>
          }
        />
      );
    }
    if (files.data.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="The vault is empty"
          description="Upload files for your employees to look things up in."
        />
      );
    }
    if (isSearching && search.isPending) return <SubviewState state="loading" title="Searching" />;
    if (isSearching && search.isError) {
      return (
        <SubviewState
          state="error"
          title="The search failed"
          description={errorMessage(search.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void search.refetch()}>
              Retry
            </Button>
          }
        />
      );
    }
    if (shown.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="No files match"
          description="Search looks for whole words in names, tags and the contents of text files. It does not look into PDF, Word, Excel or images. Nor does it look into files that can hold passwords, such as .env, credentials.json and secrets.yaml, if you added them after v3.7.0."
        />
      );
    }
    return <FileTable files={shown} onOpen={setOpenFileId} />;
  }

  return (
    <div className="rack">
      <ViewHeader
        title={TITLE}
        description={
          stats
            ? `${plural(stats.fileCount, 'file')}, ${formatBytes(stats.totalBytes)} in total.`
            : 'Files the whole company can work from.'
        }
        actions={
          <Button size="xs" disabled={upload.isPending} onClick={() => upload.mutate()}>
            {upload.isPending ? 'Uploading…' : 'Upload'}
          </Button>
        }
      />
      <Plate bodyClassName="flex flex-col gap-3">
        <Input
          aria-label="Search files"
          placeholder="Search files"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />
        <FormError error={upload.error} />
        {fileList()}
      </Plate>

      <DetailSheet
        open={openFile !== undefined}
        onClose={() => setOpenFileId(null)}
        label="File"
        description="Details and integrity of one file."
      >
        {openFile ? (
          <FileDetail key={openFile.id} file={openFile} onClose={() => setOpenFileId(null)} />
        ) : null}
      </DetailSheet>
    </div>
  );
}

function FileTable({
  files,
  onOpen,
}: {
  files: readonly VaultFile[];
  onOpen: (fileId: string) => void;
}) {
  return (
    <Glass className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">File</th>
            <th scope="col">Type</th>
            <th scope="col" className="num">
              Size
            </th>
            <th scope="col">Added</th>
          </tr>
        </thead>
        <tbody>
          {files.map((file) => (
            <tr key={file.id}>
              <td className="w-full max-w-0">
                <button
                  type="button"
                  onClick={() => onOpen(file.id)}
                  className="block max-w-full truncate rounded-inset text-left hover:text-lit"
                >
                  {file.originalName}
                </button>
                {file.tags.length > 0 ? (
                  <span className="block truncate text-caption text-muted-foreground">
                    {file.tags.join(', ')}
                  </span>
                ) : null}
              </td>
              <td>{fileTypeLabel(file)}</td>
              <td className="num whitespace-nowrap">{formatBytes(file.sizeBytes)}</td>
              <td className="whitespace-nowrap">{formatDateTime(file.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Glass>
  );
}
