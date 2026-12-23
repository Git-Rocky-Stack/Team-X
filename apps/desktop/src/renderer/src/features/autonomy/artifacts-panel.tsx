import type { ArtifactSourceKind } from '@team-x/shared-types';
import { useState } from 'react';

import { ArtifactDetail } from './artifact-detail.js';
import { ARTIFACT_SOURCES, artifactSourceLabel, artifactTitle } from './artifact-text.js';
import { LoadError } from './load-error.js';

import { Lamp, Plate, Segmented, ViewState } from '@/components/console/index.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useArtifactEventSync, useArtifacts } from '@/hooks/use-artifacts.js';
import { formatRelative } from '@/lib/format.js';

/** Newest first. Enough to scan; older outputs stay on their tickets and in Files. */
const LIMIT = 100;

export function ArtifactsPanel({ companyId }: { companyId: string }) {
  const artifacts = useArtifacts(companyId, LIMIT);
  useArtifactEventSync(companyId, LIMIT);
  const [filter, setFilter] = useState<'all' | ArtifactSourceKind>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  if (artifacts.isLoading) return <ViewState state="loading" title="Loading artifacts" />;
  if (!artifacts.data) {
    return (
      <LoadError
        title="Artifacts could not be loaded"
        error={artifacts.error}
        onRetry={() => void artifacts.refetch()}
      />
    );
  }
  if (artifacts.data.length === 0) {
    return (
      <ViewState
        state="empty"
        title="No artifacts yet"
        description="Routine tickets, runtime output, decisions and uploaded files are recorded here."
      />
    );
  }

  const present = ARTIFACT_SOURCES.filter((source) =>
    artifacts.data.some((artifact) => artifact.sourceKind === source.value),
  );
  // Outputs only accumulate, but the list is capped, so a filtered source can still age out.
  const active = present.some((source) => source.value === filter) ? filter : 'all';
  const visible = artifacts.data.filter(
    (artifact) => active === 'all' || artifact.sourceKind === active,
  );
  const open = artifacts.data.find((artifact) => artifact.id === openId) ?? null;

  return (
    <Plate bodyClassName="space-y-4" data-artifacts-panel="">
      {present.length > 1 ? (
        <Segmented
          label="Source"
          options={[
            { value: 'all', label: 'All' },
            ...present.map(({ value, filterLabel }) => ({ value, label: filterLabel })),
          ]}
          value={active}
          onChange={setFilter}
        />
      ) : null}
      <div className="glass divide-y divide-hairline">
        {visible.map((artifact) => (
          <button
            key={artifact.id}
            type="button"
            className="display-row py-3"
            data-artifact-card={artifact.id}
            onClick={() => setOpenId(artifact.id)}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body-strong">{artifactTitle(artifact)}</span>
              <span className="block text-caption text-muted-foreground">
                {artifactSourceLabel(artifact.sourceKind)}
              </span>
            </span>
            {artifact.status === 'pending' ? <Lamp label="Not published yet" tone="hold" /> : null}
            <span className="shrink-0 text-caption text-muted-foreground">
              {formatRelative(artifact.createdAt)}
            </span>
          </button>
        ))}
      </div>

      <DetailSheet
        open={open !== null}
        onClose={() => setOpenId(null)}
        label="Artifact"
        description="One recorded output and where it came from."
      >
        {open ? <ArtifactDetail artifact={open} onClose={() => setOpenId(null)} /> : null}
      </DetailSheet>
    </Plate>
  );
}
