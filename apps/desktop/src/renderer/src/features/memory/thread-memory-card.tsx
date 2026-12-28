import { Button } from '@/components/ui/button.js';
import { useRunCheckpoints, useThreadDigest } from '@/hooks/use-memory.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

interface ThreadMemoryCardProps {
  companyId: string | null;
  threadId: string | null;
  className?: string;
}

/** What an employee carries over from this thread, in one line. Autonomy, Memory has the rest. */
export function ThreadMemoryCard({ companyId, threadId, className }: ThreadMemoryCardProps) {
  const digestQuery = useThreadDigest(companyId, threadId);
  const checkpointsQuery = useRunCheckpoints(companyId, threadId, 1);
  const openAutonomyMemory = useAppStore((state) => state.openAutonomyMemory);

  if (!companyId || !threadId) return null;

  const failed = digestQuery.isError || checkpointsQuery.isError;
  const summary = digestQuery.data?.summary ?? checkpointsQuery.data?.[0]?.progressSummary ?? null;
  // Nothing remembered is the normal case for a new thread, so it takes no room.
  if (!failed && !summary) return null;

  return (
    <div
      className={cn('flex items-center justify-between gap-3', className)}
      data-thread-memory-card=""
    >
      <p
        className="min-w-0 truncate text-caption text-muted-foreground"
        title={summary ?? undefined}
      >
        {failed ? 'The memory of this thread could not be read.' : `Remembers: ${summary}`}
      </p>
      <Button
        size="xs"
        variant="ghost"
        className="px-0"
        onClick={() => openAutonomyMemory(threadId)}
        data-thread-memory-open=""
      >
        Inspect
      </Button>
    </div>
  );
}
