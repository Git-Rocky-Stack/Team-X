import type { ChatMessage, Employee } from '@team-x/shared-types';
import { useEffect, useRef } from 'react';

import { DetailBody, Lamp, Message, SubviewState } from '@/components/console/index.js';

interface MessageListProps {
  messages: ChatMessage[];
  streamingText: string;
  isStreaming: boolean;
  employeeName: string;
  /** Several people are talking, so each message names its author. */
  isAgentThread?: boolean;
  /** Resolves those names. */
  employees?: Employee[];
}

/** A conversation, pinned to its newest message. */
export function MessageList({
  messages,
  streamingText,
  isStreaming,
  employeeName,
  isAgentThread,
  employees,
}: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const visibleMessages = messages.filter(
    (message) => message.authorKind === 'user' || message.content.trim().length > 0,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when either of them grows
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [visibleMessages.length, streamingText]);

  function authorOf(message: ChatMessage): string | undefined {
    if (!isAgentThread) return undefined;
    if (message.authorKind === 'user') return 'You';
    return (
      employees?.find((employee) => employee.id === message.authorId)?.name ??
      (message.authorKind === 'employee' ? 'Former employee' : employeeName)
    );
  }

  return (
    <DetailBody className="flex flex-col gap-3 space-y-0">
      {visibleMessages.length === 0 && !isStreaming ? (
        <SubviewState
          state="empty"
          title={isAgentThread ? 'Nothing said yet' : `Say something to ${employeeName}`}
          description={
            isAgentThread
              ? 'Messages appear here as the employees write them.'
              : 'Ask a question or hand over work. Replies stream in here.'
          }
        />
      ) : null}

      {visibleMessages.map((message) => (
        <Message key={message.id} mine={message.authorKind === 'user'} author={authorOf(message)}>
          {message.content}
        </Message>
      ))}

      {isStreaming ? (
        <>
          {streamingText.length > 0 ? (
            <Message author={isAgentThread ? employeeName : undefined}>{streamingText}</Message>
          ) : null}
          <Lamp
            tone="live"
            label={streamingText.length > 0 ? 'Writing' : `${employeeName} is thinking`}
          />
        </>
      ) : null}

      <div ref={bottomRef} />
    </DetailBody>
  );
}
