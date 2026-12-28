import type { ThreadDigestFreshnessState } from '@team-x/shared-types';

import { LoadError } from './load-error.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { RichText } from '@/components/ui/rich-text.js';
import { useThreadDigest } from '@/hooks/use-memory.js';
import { formatRelative } from '@/lib/format.js';

const FRESHNESS: Record<ThreadDigestFreshnessState, { label: string; tone: LampTone }> = {
  fresh: { label: 'Up to date', tone: 'go' },
  stale: { label: 'Behind', tone: 'hold' },
  degraded: { label: 'Incomplete', tone: 'fault' },
};

/** The running summary that stands in for older messages. */
export function MemoryDigest({ companyId, threadId }: { companyId: string; threadId: string }) {
  const digest = useThreadDigest(companyId, threadId);
  const freshness = digest.data ? FRESHNESS[digest.data.freshness] : null;

  function body() {
    if (digest.isLoading) return <SubviewState state="loading" title="Loading digest" />;
    if (digest.isError) {
      return (
        <LoadError
          inPlate
          title="The digest could not be loaded"
          error={digest.error}
          onRetry={() => void digest.refetch()}
        />
      );
    }
    if (!digest.data) {
      return (
        <SubviewState
          state="empty"
          title="No digest yet"
          description="One is written after the first successful run on this thread."
        />
      );
    }
    const { summary, pinnedFacts, estimatedTokens, updatedAt } = digest.data;
    return (
      <>
        <RichText className="max-w-[72ch] text-body">{summary}</RichText>
        {pinnedFacts.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-silk text-muted-foreground">Pinned facts</h3>
            <ul className="tray divide-y divide-hairline">
              {pinnedFacts.map((fact) => (
                <li key={fact.id} className="px-4 py-2 text-body-sm">
                  {fact.fact}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-caption text-muted-foreground">
          Written {formatRelative(updatedAt).toLowerCase()}, about{' '}
          {estimatedTokens.toLocaleString()} tokens
        </p>
      </>
    );
  }

  return (
    <Plate
      title="Digest"
      action={freshness ? <Lamp label={freshness.label} tone={freshness.tone} /> : undefined}
      bodyClassName="space-y-4"
    >
      {body()}
    </Plate>
  );
}
