import type { RagRebuildAllResponse } from '@team-x/shared-types';

import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded } from './settings-plate.js';

import { Lamp, Plate, Readout, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useDeleteRag, useRagStats, useRebuildRag } from '@/hooks/use-rag.js';
import { formatRelative, plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

function rebuildOutcome({ scheduled, failed }: RagRebuildAllResponse): string {
  if (scheduled + failed === 0) return 'There is nothing to index yet.';
  return `${plural(scheduled, 'source')} indexed again.`;
}

/** What a rebuild could not read, or null when it read everything. */
function rebuildProblem(result: RagRebuildAllResponse | undefined): string | null {
  if (!result?.failed) return null;
  const { failed, failureReason } = result;
  const keeps = failed === 1 ? 'keeps its' : 'keep their';
  const problem = `${plural(failed, 'source')} could not be read again and ${keeps} old passages.`;
  return failureReason ? `${problem} ${failureReason}` : problem;
}

/** What retrieval has indexed for this workspace, and the two ways to start over. */
export function RagIndexPlate() {
  const companyId = useAppStore((state) => state.companyId);
  const statsQuery = useRagStats(companyId);
  const rebuildIndex = useRebuildRag(companyId);
  const deleteIndex = useDeleteRag(companyId);
  const index = statsQuery.data;
  const running = index?.enabled && !index.problem;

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
              <FormError error={stats.problem} />
              <SettingRows>
                <SettingRow
                  label="Rebuild"
                  hint={
                    rebuildIndex.data
                      ? rebuildOutcome(rebuildIndex.data)
                      : 'Reads every source again, also what was written while the provider was off. Search keeps using the old passages until the new ones are in.'
                  }
                >
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={rebuildIndex.isPending}
                    onClick={() => rebuildIndex.mutate()}
                  >
                    {rebuildIndex.isPending ? 'Rebuilding…' : 'Rebuild'}
                  </Button>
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
              <FormError error={rebuildIndex.error ?? rebuildProblem(rebuildIndex.data)} />
              <FormError error={deleteIndex.error} />
            </>
          )}
        </Loaded>
      ) : (
        <SubviewState state="empty" title="Select a workspace to see its index" />
      )}
    </Plate>
  );
}
