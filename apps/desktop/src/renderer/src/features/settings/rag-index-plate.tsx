import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded } from './settings-plate.js';

import { Lamp, Plate, Readout, SubviewState } from '@/components/console/index.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useDeleteRag, useRagStats, useRebuildRag } from '@/hooks/use-rag.js';
import { formatRelative, plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

/** What retrieval has indexed for this workspace, and the two ways to start over. */
export function RagIndexPlate() {
  const companyId = useAppStore((state) => state.companyId);
  const statsQuery = useRagStats(companyId);
  const rebuildIndex = useRebuildRag(companyId);
  const deleteIndex = useDeleteRag(companyId);
  const running = statsQuery.data?.enabled;

  return (
    <Plate
      title="Search index"
      action={
        running === undefined ? null : (
          <Lamp label={running ? 'Running' : 'Off'} tone={running ? 'go' : 'off'} />
        )
      }
      bodyClassName="space-y-4"
    >
      {companyId ? (
        <Loaded query={statsQuery} what="the search index">
          {(stats) => (
            <>
              <div className="flex flex-wrap gap-12">
                <Readout label="Passages" value={stats.embeddingCount.toLocaleString()} />
                <Readout label="Last indexed" value={formatRelative(stats.lastIndexedAt)} />
              </div>
              <SettingRows>
                <SettingRow
                  label="Rebuild"
                  hint={
                    rebuildIndex.data
                      ? `${plural(rebuildIndex.data.scheduled, 'source')} queued for indexing.`
                      : 'Clears the index, then reads every source again.'
                  }
                >
                  <ConfirmButton
                    label="Rebuild"
                    confirmLabel="Clear and rebuild"
                    pendingLabel="Rebuilding…"
                    pending={rebuildIndex.isPending}
                    onConfirm={() => rebuildIndex.mutate()}
                  />
                </SettingRow>
                <SettingRow
                  label="Delete"
                  hint={
                    deleteIndex.data
                      ? `${plural(deleteIndex.data.deleted, 'passage')} deleted.`
                      : 'Clears the index. Only new content is indexed afterwards.'
                  }
                >
                  <ConfirmButton
                    label="Delete"
                    confirmLabel="Delete the index"
                    pendingLabel="Deleting…"
                    pending={deleteIndex.isPending}
                    onConfirm={() => deleteIndex.mutate()}
                  />
                </SettingRow>
              </SettingRows>
              <FormError error={rebuildIndex.error ?? deleteIndex.error} />
            </>
          )}
        </Loaded>
      ) : (
        <SubviewState state="empty" title="Select a workspace to see its index" />
      )}
    </Plate>
  );
}
