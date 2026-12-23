import type { Employee } from '@team-x/shared-types';
import type { ReactNode } from 'react';

import { ThreadList, groupThreads, isAgentThread, isCopilotThread } from './thread-list.js';

import { Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useThreadList } from '@/hooks/use-chat.js';
import { useAppStore } from '@/store/app-store.js';

interface ChatViewProps {
  companyId: string | null;
  employees: Employee[];
}

export function ChatView({ companyId, employees }: ChatViewProps) {
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const openThread = useAppStore((s) => s.openThread);
  const { data: threads = [], isLoading, isError, refetch } = useThreadList(companyId);

  function handleSelectThread(threadId: string) {
    const thread = threads.find((candidate) => candidate.id === threadId);
    if (!thread) return;

    if (isCopilotThread(thread)) {
      openThread({
        threadId,
        isAgentThread: false,
        isCopilotThread: true,
        employeeId: null,
      });
      return;
    }

    if (isAgentThread(thread)) {
      openThread({ threadId, isAgentThread: true, employeeId: null });
      return;
    }

    const employeeMember = thread.members.find((member) => member.memberKind === 'employee');
    openThread({
      threadId,
      isAgentThread: false,
      employeeId: employeeMember?.memberId ?? null,
    });
  }

  function body(): { state: string; content: ReactNode } {
    if (companyId === null) {
      return {
        state: 'no-company',
        content: (
          <ViewState
            state="empty"
            title="No workspace selected"
            description="Choose or create a workspace to see its conversations."
          />
        ),
      };
    }
    if (isLoading) {
      return {
        state: 'loading',
        content: <ViewState state="loading" title="Loading conversations" />,
      };
    }
    if (isError) {
      return {
        state: 'error',
        content: (
          <ViewState
            state="error"
            title="Conversations could not load"
            action={
              <Button
                variant="outline"
                size="xs"
                data-chat-view-retry=""
                onClick={() => void refetch()}
              >
                Retry
              </Button>
            }
          />
        ),
      };
    }
    if (threads.length === 0) {
      return {
        state: 'empty',
        content: (
          <ViewState
            state="empty"
            title="No conversations yet"
            description="Select someone in the team list to send the first message."
          />
        ),
      };
    }
    return {
      state: 'ready',
      content: (
        <div className="rack" data-chat-view-roster="">
          {groupThreads(threads).map((group) => (
            <Plate key={group.title} title={group.title} note={String(group.threads.length)}>
              <ThreadList
                threads={group.threads}
                employees={employees}
                activeThreadId={activeThreadId}
                onSelectThread={handleSelectThread}
              />
            </Plate>
          ))}
        </div>
      ),
    };
  }

  const { state, content } = body();
  return (
    <div className="rack" data-chat-view="" data-chat-view-state={state}>
      <ViewHeader
        title="Chat"
        description="Every thread in this workspace: yours, the Copilot’s, and those between employees."
      />
      {content}
    </div>
  );
}
