import { useMutation } from '@tanstack/react-query';
import type { VaultFile } from '@team-x/shared-types';

import { fileTypeLabel } from './file-type.js';

import {
  DetailBody,
  DetailFacts,
  DetailHeader,
  DetailSection,
  Lamp,
  Tag,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useVaultDelete, useVaultVerify } from '@/hooks/use-vault.js';
import { formatBytes, formatDateTime } from '@/lib/format.js';
import { ipc } from '@/lib/ipc.js';

interface FileDetailProps {
  file: VaultFile;
  onClose: () => void;
}

export function FileDetail({ file, onClose }: FileDetailProps) {
  const reveal = useMutation({ mutationFn: () => ipc.vault.reveal(file.id) });
  const verify = useVaultVerify();
  const remove = useVaultDelete();

  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={file.originalName}
        onClose={onClose}
        actions={
          <>
            <Button
              variant="outline"
              size="xs"
              disabled={reveal.isPending}
              onClick={() => reveal.mutate()}
            >
              Show in folder
            </Button>
            <ConfirmButton
              label="Delete"
              confirmLabel="Delete file"
              pendingLabel="Deleting…"
              pending={remove.isPending}
              onConfirm={() => remove.mutate(file.id, { onSuccess: onClose })}
            />
          </>
        }
      />
      <DetailBody>
        <FormError error={reveal.error ?? remove.error} />
        <DetailFacts
          facts={[
            { label: 'Type', value: fileTypeLabel(file) },
            { label: 'Size', value: formatBytes(file.sizeBytes) },
            { label: 'Added', value: formatDateTime(file.createdAt) },
            { label: 'Changed', value: formatDateTime(file.updatedAt) },
          ]}
        />
        {file.tags.length > 0 ? (
          <DetailSection title="Tags">
            <div className="flex flex-wrap gap-1">
              {file.tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </div>
          </DetailSection>
        ) : null}
        <DetailSection title="Integrity">
          <p className="text-body-sm text-muted-foreground">
            The vault recorded this SHA-256 fingerprint when the file was added. Verifying reads the
            file again and compares.
          </p>
          <p className="glass break-all px-4 py-2 text-code-sm">{file.sha256}</p>
          <div className="flex items-center gap-4">
            <Button
              variant="outline"
              size="xs"
              disabled={verify.isPending}
              onClick={() => verify.mutate(file.id)}
            >
              {verify.isPending ? 'Verifying…' : 'Verify'}
            </Button>
            {verify.data ? (
              <output className="flex items-center gap-3 text-body-sm">
                <Lamp
                  label={verify.data.ok ? 'Intact' : 'Changed'}
                  tone={verify.data.ok ? 'go' : 'fault'}
                />
                {verify.data.ok
                  ? 'The file is exactly as it was added.'
                  : 'The file is not the one that was added.'}
              </output>
            ) : null}
            <FormError error={verify.error} />
          </div>
        </DetailSection>
      </DetailBody>
    </div>
  );
}
