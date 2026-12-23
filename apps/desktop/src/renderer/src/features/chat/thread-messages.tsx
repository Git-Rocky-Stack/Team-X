import type { Employee } from '@team-x/shared-types';

import { MessageList } from './message-list.js';

import { DetailBody, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useChatMessages } from '@/hooks/use-chat.js';
import { useAppStore } from '@/store/app-store.js';

interface ThreadMessagesProps {
  /** Null while the thread is being opened. */
  threadId: string | null;
  employees: Employee[];
  /** The one other person in the thread, when there is only one. */
  directWith?: string;
}

/** A thread's messages, with the reply that is being written in it. */
export function ThreadMessages({ threadId, employees, directWith }: ThreadMessagesProps) {
  const { data: messages = [], isPending, isError, refetch } = useChatMessages(threadId);
  const turn = useAppStore((s) => (threadId ? s.turns[threadId] : undefined));
  const writer = employees.find((employee) => employee.id === turn?.employeeId)?.name;

  if (isPending || isError) {
    return (
      <DetailBody>
        {isError ? (
          <SubviewState
            state="error"
            title="The messages could not be loaded"
            action={
              <Button size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          <SubviewState state="loading" title="Loading messages" />
        )}
      </DetailBody>
    );
  }

  return (
    <MessageList
      // What is stored of the reply so far is older than what has streamed in.
      messages={turn ? messages.filter(({ id }) => id !== turn.messageId) : messages}
      streamingText={turn?.text ?? ''}
      isStreaming={turn !== undefined}
      employeeName={directWith ?? writer ?? 'Copilot'}
      isAgentThread={directWith === undefined}
      employees={employees}
    />
  );
}
