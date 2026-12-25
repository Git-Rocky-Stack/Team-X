import type { ReactNode } from 'react';

import { DetailHeader } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ThreadMemoryCard } from '@/features/memory/thread-memory-card.js';
import { useAppStore } from '@/store/app-store.js';

interface ThreadHeaderProps {
  title: string;
  meta: ReactNode;
  threadId: string | null;
}

/** The head of any open conversation: who it is with, the way back to the index, what is remembered. */
export function ThreadHeader({ title, meta, threadId }: ThreadHeaderProps) {
  const companyId = useAppStore((s) => s.companyId);
  const setChatOpen = useAppStore((s) => s.setChatOpen);
  const setThreadListView = useAppStore((s) => s.setThreadListView);
  return (
    <>
      <DetailHeader
        title={title}
        meta={meta}
        actions={
          <Button variant="outline" size="xs" onClick={() => setThreadListView(true)}>
            Threads
          </Button>
        }
        onClose={() => setChatOpen(false)}
      />
      <ThreadMemoryCard companyId={companyId} threadId={threadId} className="shrink-0 px-8 pt-4" />
    </>
  );
}
