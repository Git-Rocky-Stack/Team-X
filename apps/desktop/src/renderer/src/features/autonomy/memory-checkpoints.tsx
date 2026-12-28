import type { RunCheckpoint, RunCheckpointKind } from '@team-x/shared-types';

import { checkpointLabel } from '../memory/memory-formatters.js';

import { LoadError } from './load-error.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { useRunCheckpoints } from '@/hooks/use-memory.js';
import { formatDateTime, formatRelative, humanize, plural } from '@/lib/format.js';

const TONES: Record<RunCheckpointKind, LampTone> = {
  manual: 'off',
  completion: 'go',
  'routine-completed': 'go',
  stopped: 'hold',
  timeout: 'fault',
  'approval-blocked': 'hold',
  'budget-blocked': 'hold',
};

function CheckpointRow({ checkpoint }: { checkpoint: RunCheckpoint }) {
  const { checkpointKind, resumeOrigin, blockers, nextAction, unresolvedApprovalRefs } = checkpoint;
  return (
    <div className="space-y-2 px-4 py-3" data-memory-checkpoint={checkpoint.id}>
      <div className="flex items-center justify-between gap-3">
        <Lamp label={humanize(checkpointLabel(checkpointKind))} tone={TONES[checkpointKind]} />
        <span className="shrink-0 text-caption text-muted-foreground">
          {formatRelative(checkpoint.createdAt)}
        </span>
      </div>
      <p className="break-words text-body-sm">{checkpoint.progressSummary}</p>
      {blockers.length > 0 ? (
        <ul className="space-y-1 text-caption text-hold">
          {blockers.map((blocker) => (
            <li key={`${blocker.kind}-${blocker.refId}-${blocker.summary}`}>{blocker.summary}</li>
          ))}
        </ul>
      ) : null}
      {unresolvedApprovalRefs.length > 0 ? (
        <p className="text-caption text-hold">
          Waiting on {plural(unresolvedApprovalRefs.length, 'approval')}
        </p>
      ) : null}
      {nextAction ? <p className="text-caption">Next: {nextAction}</p> : null}
      {resumeOrigin ? (
        <p className="text-caption text-muted-foreground">
          Picked up after: {checkpointLabel(resumeOrigin.checkpointKind).toLowerCase()},{' '}
          {formatDateTime(resumeOrigin.createdAt, 'time not recorded')}
        </p>
      ) : null}
    </div>
  );
}

interface MemoryCheckpointsProps {
  companyId: string;
  threadId: string;
  limit: number;
}

/** Where runs on the thread stopped, and what the next one picks up. */
export function MemoryCheckpoints({ companyId, threadId, limit }: MemoryCheckpointsProps) {
  const checkpoints = useRunCheckpoints(companyId, threadId, limit);

  function body() {
    if (checkpoints.isLoading) return <SubviewState state="loading" title="Loading checkpoints" />;
    if (!checkpoints.data) {
      return (
        <LoadError
          inPlate
          title="Checkpoints could not be loaded"
          error={checkpoints.error}
          onRetry={() => void checkpoints.refetch()}
        />
      );
    }
    if (checkpoints.data.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="No checkpoints yet"
          description="Each run leaves one when it finishes, stops or is blocked."
        />
      );
    }
    return (
      <div className="glass divide-y divide-hairline">
        {checkpoints.data.map((checkpoint) => (
          <CheckpointRow key={checkpoint.id} checkpoint={checkpoint} />
        ))}
      </div>
    );
  }

  return <Plate title="Checkpoints">{body()}</Plate>;
}
