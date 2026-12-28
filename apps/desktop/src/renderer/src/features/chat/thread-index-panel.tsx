import type { Employee } from '@team-x/shared-types';
import { useState } from 'react';

import { ThreadList, groupThreads, openThreadOptions } from './thread-list.js';

import {
  DetailBody,
  DetailHeader,
  DetailSection,
  Screws,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { TicketDetailPanel } from '@/features/tickets/ticket-detail.js';
import { useThreadList } from '@/hooks/use-chat.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

interface ThreadIndexPanelProps {
  companyId: string | null;
  employees: Employee[];
}

/** Every thread in the workspace. A ticket's thread opens beside the index, the others replace it. */
export function ThreadIndexPanel({ companyId, employees }: ThreadIndexPanelProps) {
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const openThread = useAppStore((s) => s.openThread);
  const setChatOpen = useAppStore((s) => s.setChatOpen);
  const { data: threads = [], isLoading, isError, refetch } = useThreadList(companyId);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = threads.find((thread) => thread.id === previewId);

  function select(threadId: string) {
    const thread = threads.find((candidate) => candidate.id === threadId);
    if (!thread) return;
    if (thread.kind === 'ticket') setPreviewId(thread.id);
    else openThread(openThreadOptions(thread));
  }

  function body() {
    if (isLoading) return <SubviewState state="loading" title="Loading conversations" />;
    if (isError) {
      return (
        <SubviewState
          state="error"
          title="Conversations could not be loaded"
          action={
            <Button size="xs" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      );
    }
    if (threads.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="No conversations yet"
          description="Select someone in the team list to send the first message."
        />
      );
    }
    return groupThreads(threads).map((group) => (
      <DetailSection key={group.title} title={group.title}>
        <ThreadList
          threads={group.threads}
          employees={employees}
          activeThreadId={preview?.id ?? activeThreadId}
          onSelectThread={select}
        />
      </DetailSection>
    ));
  }

  return (
    <>
      {preview ? (
        <TicketPreview
          threadId={preview.id}
          companyId={companyId}
          employees={employees}
          onClose={() => setPreviewId(null)}
        />
      ) : null}
      <DetailHeader
        title="Threads"
        meta={isLoading || isError ? undefined : plural(threads.length, 'conversation')}
        onClose={() => setChatOpen(false)}
      />
      <DetailBody>{body()}</DetailBody>
    </>
  );
}

interface TicketPreviewProps extends ThreadIndexPanelProps {
  threadId: string;
  onClose: () => void;
}

/** The ticket behind a ticket thread. Beside the drawer when there is room, over it when not. */
function TicketPreview({ threadId, companyId, employees, onClose }: TicketPreviewProps) {
  const { data: tickets = [], isLoading } = useTickets(companyId);
  const ticketId = tickets.find((ticket) => ticket.threadId === threadId)?.id;

  return (
    <div
      className="plate plate-raised absolute inset-0 z-20 flex animate-fade-in flex-col xl:left-auto xl:right-full xl:mr-1 xl:w-[560px]"
      data-thread-ticket-preview=""
    >
      <Screws />
      {ticketId ? (
        <TicketDetailPanel ticketId={ticketId} employees={employees} onClose={onClose} />
      ) : (
        <div data-thread-ticket-preview-state={isLoading ? 'loading' : 'missing'}>
          <DetailHeader title="Ticket" onClose={onClose} />
          {isLoading ? (
            <SubviewState state="loading" title="Loading ticket" />
          ) : (
            <SubviewState
              state="empty"
              title="No ticket for this conversation"
              description="It may have been deleted. What was said is still in Chat."
            />
          )}
        </div>
      )}
    </div>
  );
}
