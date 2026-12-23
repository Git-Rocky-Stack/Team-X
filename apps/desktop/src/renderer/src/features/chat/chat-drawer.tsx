import { useQueryClient } from '@tanstack/react-query';
import type { Employee } from '@team-x/shared-types';
import { useEffect } from 'react';

import { DirectChatPanel } from './direct-chat-panel.js';
import { deliverQueuedMessages } from './direct-messages.js';
import { ThreadIndexPanel } from './thread-index-panel.js';
import { AgentTranscript, CopilotTranscript, FormerEmployeeTranscript } from './transcripts.js';

import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useThreadList } from '@/hooks/use-chat.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { useAppStore } from '@/store/app-store.js';

interface ChatDrawerProps {
  employees: Employee[];
}

/**
 * The right-side sheet for conversations. It stays mounted while closed,
 * because queued messages go out whether or not anyone is looking.
 */
export function ChatDrawer({ employees }: ChatDrawerProps) {
  const client = useQueryClient();
  useEffect(() => deliverQueuedMessages(client), [client]);

  const companyId = useAppStore((s) => s.companyId);
  const chatOpen = useAppStore((s) => s.chatOpen);
  const setChatOpen = useAppStore((s) => s.setChatOpen);
  const selectedEmployeeId = useAppStore((s) => s.selectedEmployeeId);
  const threadId = useAppStore((s) => s.activeThreadId);
  const threadListView = useAppStore((s) => s.threadListView);
  const viewingAgentThread = useAppStore((s) => s.viewingAgentThread);
  const viewingCopilotThread = useAppStore((s) => s.viewingCopilotThread);
  const { data: threads = [] } = useThreadList(companyId);
  const { data: everyone = employees } = useEveryEmployee(chatOpen ? companyId : null);

  function panel() {
    if (threadListView) return <ThreadIndexPanel companyId={companyId} employees={employees} />;
    if (threadId && (viewingCopilotThread || viewingAgentThread)) {
      const Transcript = viewingCopilotThread ? CopilotTranscript : AgentTranscript;
      const thread = threads.find((candidate) => candidate.id === threadId);
      return <Transcript threadId={threadId} thread={thread} employees={everyone} />;
    }
    const employee = employees.find((candidate) => candidate.id === selectedEmployeeId);
    if (employee) {
      return <DirectChatPanel key={employee.id} employee={employee} employees={employees} />;
    }
    const former = everyone.find(
      ({ id, status }) => id === selectedEmployeeId && status === 'fired',
    );
    if (!former || !threadId) return null;
    return <FormerEmployeeTranscript threadId={threadId} employee={former} employees={everyone} />;
  }

  const content = chatOpen ? panel() : null;
  if (!content) return null;

  return (
    <DetailSheet
      open
      onClose={() => setChatOpen(false)}
      label="Chat"
      description="Conversations in this workspace."
    >
      {content}
    </DetailSheet>
  );
}
