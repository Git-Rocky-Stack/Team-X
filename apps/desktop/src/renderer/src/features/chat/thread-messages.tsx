import type { ChatMessage, Employee, WaitingMessage } from '@team-x/shared-types';

import { MessageList } from './message-list.js';

import { DetailBody, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useChatMessages, usePendingReplies } from '@/hooks/use-chat.js';
import { useAppStore } from '@/store/app-store.js';
import type { Turn } from '@/store/turns.js';

interface ThreadMessagesProps {
  /** Null while the thread is being opened. */
  threadId: string | null;
  employees: Employee[];
  /** The one other person in the thread, when there is only one. */
  directWith?: string;
}

/**
 * What was said before the reply that is being written, and what was sent since.
 * What is stored of the reply so far is older than what has streamed in.
 */
function aroundReply(messages: ChatMessage[], turn: Turn, waiting: WaitingMessage[]) {
  const reply = messages.findIndex(({ id }) => id === turn.messageId);
  if (reply !== -1) return [messages.slice(0, reply), messages.slice(reply + 1)];
  const next = messages.findIndex(({ id }) => waiting.some(({ messageId }) => messageId === id));
  return next === -1 ? [messages, []] : [messages.slice(0, next), messages.slice(next)];
}

/** A thread's messages, with the reply that is being written in it. */
export function ThreadMessages({ threadId, employees, directWith }: ThreadMessagesProps) {
  const { data: messages = [], isPending, isError, refetch } = useChatMessages(threadId);
  const { data: pending } = usePendingReplies(threadId);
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

  const [before = messages, after = []] = turn
    ? aroundReply(messages, turn, pending?.waiting ?? [])
    : [];
  return (
    <MessageList
      messages={before}
      sentSince={after}
      streamingText={turn?.text ?? ''}
      isStreaming={turn !== undefined}
      employeeName={directWith ?? writer ?? 'Copilot'}
      isAgentThread={directWith === undefined}
      employees={employees}
    />
  );
}
