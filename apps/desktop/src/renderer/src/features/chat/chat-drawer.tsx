/**
 * The right-side sheet for conversations. Zustand picks one of four views:
 *
 *   - `threadListView`: every thread in the workspace
 *   - `viewingCopilotThread`: a Copilot run, read only
 *   - `viewingAgentThread`: employees talking to each other, read only
 *   - `selectedEmployeeId`: the user's own thread with one employee
 */

import { useQueryClient } from '@tanstack/react-query';
import type { Employee } from '@team-x/shared-types';
import { AUTO_THREAD_ID } from '@team-x/shared-types';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Composer } from './composer.js';
import { MessageList } from './message-list.js';
import {
  ThreadList,
  isAgentThread as checkAgentThread,
  isCopilotThread as checkCopilotThread,
  groupThreads,
  threadDisplayName,
} from './thread-list.js';
import { TurnFailureNotice } from './turn-failure-notice.js';

import {
  DetailBody,
  DetailFooter,
  DetailHeader,
  DetailSection,
  Lamp,
  Screws,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { ThreadMemoryCard } from '@/features/memory/thread-memory-card.js';
import { TicketDetailPanel } from '@/features/tickets/ticket-detail.js';
import { type AgentStreamResult, useAgentStepStream } from '@/hooks/use-agent-step-stream.js';
import { useChatMessages, useSendMessage, useStopChat, useThreadList } from '@/hooks/use-chat.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { employeeStatus } from '@/lib/employee-labels.js';
import { humanize, plural } from '@/lib/format.js';
import { ipc } from '@/lib/ipc.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

interface ChatDrawerProps {
  employees: Employee[];
}

interface TicketThreadPreviewPanelProps {
  ticketId: string | null;
  employees: Employee[];
  onClose: () => void;
}

/** The ticket behind a ticket thread. Beside the drawer when there is room, over it when not. */
function TicketThreadPreviewPanel({ ticketId, employees, onClose }: TicketThreadPreviewPanelProps) {
  return (
    <div
      className="plate plate-raised absolute inset-0 z-20 flex animate-fade-in flex-col xl:left-auto xl:right-full xl:mr-1 xl:w-[560px]"
      data-thread-ticket-preview=""
    >
      <Screws />
      {ticketId ? (
        <TicketDetailPanel ticketId={ticketId} employees={employees} onClose={onClose} />
      ) : (
        <div data-thread-ticket-preview-state="loading">
          <DetailHeader title="Ticket" onClose={onClose} />
          <SubviewState state="loading" title="Loading ticket" />
        </div>
      )}
    </div>
  );
}

/** Replaces the composer in transcripts nobody can write to. */
function ReadOnlyNote({ children, fault = false }: { children: ReactNode; fault?: boolean }) {
  return (
    <DetailFooter>
      <p className={cn('text-caption', fault ? 'text-fault' : 'text-muted-foreground')}>
        {children}
      </p>
    </DetailFooter>
  );
}

/** One line on how a Copilot run is going. */
function copilotSummary(result: AgentStreamResult | null, steps: number): string {
  if (result?.kind === 'completed') {
    return `Finished in ${plural(result.payload.totalSteps, 'step')}.`;
  }
  if (result?.kind === 'failed')
    return `Stopped: ${humanize(result.payload.reason).toLowerCase()}.`;
  if (steps > 0) return `Working, ${plural(steps, 'step')} so far.`;
  return 'A conversation with the Copilot.';
}

export function ChatDrawer({ employees }: ChatDrawerProps) {
  const selectedId = useAppStore((s) => s.selectedEmployeeId);
  const chatOpen = useAppStore((s) => s.chatOpen);
  const setChatOpen = useAppStore((s) => s.setChatOpen);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const setActiveThreadId = useAppStore((s) => s.setActiveThreadId);
  const employeeLive = useAppStore((s) => s.employeeLive);
  const threadListView = useAppStore((s) => s.threadListView);
  const viewingAgentThread = useAppStore((s) => s.viewingAgentThread);
  const viewingCopilotThread = useAppStore((s) => s.viewingCopilotThread);
  const openThread = useAppStore((s) => s.openThread);
  const setThreadListView = useAppStore((s) => s.setThreadListView);
  const companyId = useAppStore((s) => s.companyId);
  const lastAgentMessageAt = useAppStore((s) => s.lastAgentMessageAt);
  const pendingDirectChat = useAppStore((s) =>
    selectedId ? (s.pendingDirectChats[selectedId] ?? null) : null,
  );
  const enqueueQueuedDirectChatMessage = useAppStore((s) => s.enqueueQueuedDirectChatMessage);
  const dequeueQueuedDirectChatMessage = useAppStore((s) => s.dequeueQueuedDirectChatMessage);
  const setDirectChatStopping = useAppStore((s) => s.setDirectChatStopping);
  const setDirectChatAwaitingReply = useAppStore((s) => s.setDirectChatAwaitingReply);
  const clearEmployeeFailure = useAppStore((s) => s.clearEmployeeFailure);
  const [threadTicketPreviewThreadId, setThreadTicketPreviewThreadId] = useState<string | null>(
    null,
  );

  const employee = employees.find((e) => e.id === selectedId) ?? null;
  const live = selectedId ? employeeLive[selectedId] : undefined;
  const displayStatus = live?.status ?? employee?.status ?? 'idle';
  const isThinking = displayStatus === 'thinking';
  const queuedCount = pendingDirectChat?.queuedMessages.length ?? 0;
  const isStopping = pendingDirectChat?.isStopping ?? false;
  const awaitingReply = pendingDirectChat?.awaitingReply ?? false;

  // Direct-message drawers must stay pinned to the user↔employee DM.
  // `live.lastThreadId` can point at ticket or employee↔employee work,
  // so using it here routes Rocky's direct message into the wrong thread.
  const effectiveThreadId = activeThreadId;
  // The latest turn on this line failed or was refused (work.failed).
  const turnFailure =
    live?.lastFailure && live.lastFailure.threadId === effectiveThreadId ? live.lastFailure : null;

  const { data: messages = [] } = useChatMessages(effectiveThreadId);
  const { data: threads = [] } = useThreadList(companyId);
  const { data: tickets = [] } = useTickets(companyId);
  const threadTicketPreviewId = threadTicketPreviewThreadId
    ? (tickets.find((candidate) => candidate.threadId === threadTicketPreviewThreadId)?.id ?? null)
    : null;
  const sendMutation = useSendMessage();
  const stopMutation = useStopChat();
  const qc = useQueryClient();
  const isDirectMessageBusy = isThinking || sendMutation.isPending || awaitingReply || isStopping;
  const shouldQueueSend = isDirectMessageBusy || queuedCount > 0;
  const canStopCurrentReply = effectiveThreadId !== null && isDirectMessageBusy;

  // Copilot thread: subscribe to the agentic-loop step stream. The hook
  // is a no-op when threadId is null OR the active thread is not a
  // Copilot thread. Phase 5 — M31 T5.
  const copilotThreadId = viewingCopilotThread ? effectiveThreadId : null;
  const { steps: copilotSteps, result: copilotResult } = useAgentStepStream(copilotThreadId);

  // Find the active thread in the threads list for agent-thread header info.
  const activeThread = threads.find((t) => t.id === effectiveThreadId);
  const agentThreadNames =
    viewingAgentThread && activeThread ? threadDisplayName(activeThread, employees) : '';

  // For agent threads: find the currently streaming participant (if any).
  const agentStreamingMember =
    viewingAgentThread && activeThread
      ? activeThread.members.find((m) => {
          const ls = employeeLive[m.memberId];
          return ls?.status === 'thinking' && ls?.lastThreadId === effectiveThreadId;
        })
      : undefined;
  const agentStreamText = agentStreamingMember
    ? (employeeLive[agentStreamingMember.memberId]?.currentStream ?? '')
    : '';
  const agentIsStreaming = agentStreamingMember !== undefined;
  const agentStreamName = agentStreamingMember
    ? (employees.find((e) => e.id === agentStreamingMember.memberId)?.name ?? 'Agent')
    : '';

  // ── Effects ────────────────────────────────────────────────────

  // Invalidate thread list when an agent-to-agent message event fires.
  useEffect(() => {
    if (lastAgentMessageAt > 0) {
      void qc.invalidateQueries({ queryKey: ['threads'] });
    }
  }, [lastAgentMessageAt, qc]);

  useEffect(() => {
    if (!chatOpen || !threadListView) {
      setThreadTicketPreviewThreadId(null);
    }
  }, [chatOpen, threadListView]);

  useEffect(() => {
    if (!threadTicketPreviewThreadId) return;
    const previewThreadStillBelongsToWorkspace = threads.some(
      (thread) => thread.id === threadTicketPreviewThreadId && thread.companyId === companyId,
    );
    if (!previewThreadStillBelongsToWorkspace) {
      setThreadTicketPreviewThreadId(null);
    }
  }, [companyId, threadTicketPreviewThreadId, threads]);

  // Opening an employee's direct line starts the thread when there is none yet,
  // so the lists of conversations have to pick it up.
  useEffect(() => {
    if (!chatOpen || !selectedId || effectiveThreadId !== null) return;
    if (threadListView || viewingAgentThread || viewingCopilotThread) return;
    let cancelled = false;
    ipc.chat
      .resolveThread({ employeeId: selectedId })
      .then((res) => {
        if (!cancelled) setActiveThreadId(res.threadId);
        void qc.invalidateQueries({ queryKey: ['threads'] });
      })
      .catch((err: unknown) => {
        console.error('[chat-drawer] resolveThread failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [
    chatOpen,
    selectedId,
    effectiveThreadId,
    setActiveThreadId,
    threadListView,
    viewingAgentThread,
    viewingCopilotThread,
    qc,
  ]);

  // Copilot thread: refetch persisted messages when the live step count
  // advances so the transcript stays in sync with `agent.step` events
  // feeding `messagesRepo.append` in AgenticLoopService. Runs exactly
  // once per new step.
  const prevCopilotStepsRef = useRef(0);
  useEffect(() => {
    if (!viewingCopilotThread || !effectiveThreadId) {
      prevCopilotStepsRef.current = 0;
      return;
    }
    if (copilotSteps.length > prevCopilotStepsRef.current) {
      prevCopilotStepsRef.current = copilotSteps.length;
      void qc.invalidateQueries({ queryKey: ['chat', effectiveThreadId] });
    }
  }, [copilotSteps.length, viewingCopilotThread, effectiveThreadId, qc]);

  // Copilot thread: when a run terminates (completed or failed) refetch
  // both the thread and message lists so the final answer + run summary
  // land in the view promptly.
  useEffect(() => {
    if (!viewingCopilotThread || !effectiveThreadId) return;
    if (copilotResult === null) return;
    void qc.invalidateQueries({ queryKey: ['chat', effectiveThreadId] });
    void qc.invalidateQueries({ queryKey: ['threads'] });
  }, [copilotResult, viewingCopilotThread, effectiveThreadId, qc]);

  // Invalidate messages when an employee transitions thinking → idle
  // (employee DM view).
  const prevStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = displayStatus;
    if (prev === 'thinking' && displayStatus === 'idle' && effectiveThreadId) {
      void qc.invalidateQueries({ queryKey: ['chat', effectiveThreadId] });
      if (selectedId) {
        setDirectChatStopping(selectedId, false);
        setDirectChatAwaitingReply(selectedId, false);
      }
    }
  }, [
    displayStatus,
    effectiveThreadId,
    qc,
    selectedId,
    setDirectChatAwaitingReply,
    setDirectChatStopping,
  ]);

  // A refused turn emits work.failed without ever going thinking, so the
  // transition above never fires: stop waiting and show what is there.
  const turnFailureAt = turnFailure?.at ?? null;
  useEffect(() => {
    if (turnFailureAt === null) return;
    void qc.invalidateQueries({ queryKey: ['chat', effectiveThreadId] });
  }, [turnFailureAt, effectiveThreadId, qc]);
  useEffect(() => {
    if (!selectedId || !turnFailure) return;
    setDirectChatAwaitingReply(selectedId, false);
    setDirectChatStopping(selectedId, false);
  }, [selectedId, turnFailure, setDirectChatAwaitingReply, setDirectChatStopping]);

  useEffect(() => {
    if (!selectedId || !isThinking || !awaitingReply) return;
    setDirectChatAwaitingReply(selectedId, false);
  }, [selectedId, isThinking, awaitingReply, setDirectChatAwaitingReply]);

  // Invalidate messages when agent-thread streaming stops.
  const prevAgentStreamRef = useRef(false);
  useEffect(() => {
    if (!viewingAgentThread || !effectiveThreadId) return;
    const prev = prevAgentStreamRef.current;
    prevAgentStreamRef.current = agentIsStreaming;
    if (prev && !agentIsStreaming) {
      void qc.invalidateQueries({ queryKey: ['chat', effectiveThreadId] });
      void qc.invalidateQueries({ queryKey: ['threads'] });
    }
  }, [agentIsStreaming, viewingAgentThread, effectiveThreadId, qc]);

  useEffect(() => {
    if (!selectedId || viewingAgentThread || viewingCopilotThread) return;
    if (queuedCount === 0) return;
    if (isThinking || sendMutation.isPending || awaitingReply || isStopping) return;
    const nextMessage = dequeueQueuedDirectChatMessage(selectedId);
    if (!nextMessage) return;
    clearEmployeeFailure(selectedId);
    setDirectChatAwaitingReply(selectedId, true);
    sendMutation.mutate(
      {
        threadId: effectiveThreadId ?? AUTO_THREAD_ID,
        employeeId: selectedId,
        content: nextMessage,
      },
      {
        onError: () => {
          setDirectChatAwaitingReply(selectedId, false);
        },
      },
    );
  }, [
    selectedId,
    viewingAgentThread,
    viewingCopilotThread,
    queuedCount,
    isThinking,
    sendMutation,
    awaitingReply,
    isStopping,
    dequeueQueuedDirectChatMessage,
    clearEmployeeFailure,
    setDirectChatAwaitingReply,
    effectiveThreadId,
  ]);

  // ── Handlers ───────────────────────────────────────────────────

  function dispatchDirectMessage(content: string, sent: () => void) {
    if (!selectedId) return;
    clearEmployeeFailure(selectedId);
    setDirectChatAwaitingReply(selectedId, true);
    sendMutation.mutate(
      {
        threadId: effectiveThreadId ?? AUTO_THREAD_ID,
        employeeId: selectedId,
        content,
      },
      {
        onSuccess: sent,
        onError: () => {
          setDirectChatAwaitingReply(selectedId, false);
        },
      },
    );
  }

  function handleSend(content: string, sent: () => void) {
    dispatchDirectMessage(content, sent);
  }

  function handleQueue(content: string) {
    if (!selectedId) return;
    enqueueQueuedDirectChatMessage(selectedId, content);
  }

  async function handleStop() {
    if (!selectedId || !effectiveThreadId || stopMutation.isPending) return;
    const result = await stopMutation.mutateAsync({ threadId: effectiveThreadId });
    if (result.stopped) {
      if (isThinking) {
        setDirectChatStopping(selectedId, true);
      } else {
        setDirectChatStopping(selectedId, false);
        setDirectChatAwaitingReply(selectedId, false);
      }
    }
  }

  function handleSelectThread(threadId: string) {
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) return;
    if (thread.kind === 'ticket') {
      setActiveThreadId(threadId);
      setThreadTicketPreviewThreadId(thread.id);
      return;
    }
    setThreadTicketPreviewThreadId(null);
    const isCopilot = checkCopilotThread(thread);
    if (isCopilot) {
      openThread({
        threadId,
        isAgentThread: false,
        isCopilotThread: true,
        employeeId: null,
      });
      return;
    }
    const isAgent = checkAgentThread(thread);
    if (isAgent) {
      openThread({ threadId, isAgentThread: true, employeeId: null });
    } else {
      const empMember = thread.members.find((m) => m.memberKind === 'employee');
      openThread({ threadId, isAgentThread: false, employeeId: empMember?.memberId ?? null });
    }
  }

  // ── Render gate ────────────────────────────────────────────────

  const showDrawer =
    chatOpen &&
    (employee !== null ||
      threadListView ||
      (viewingAgentThread && effectiveThreadId !== null) ||
      (viewingCopilotThread && effectiveThreadId !== null));

  if (!showDrawer) return null;

  const close = () => setChatOpen(false);
  const threadsPad = (
    <Button variant="outline" size="xs" onClick={() => setThreadListView(true)}>
      Threads
    </Button>
  );
  const memory = (
    <ThreadMemoryCard
      companyId={companyId}
      threadId={effectiveThreadId}
      className="shrink-0 px-8 pt-4"
    />
  );

  function panel() {
    if (threadListView) {
      return (
        <>
          {threadTicketPreviewThreadId ? (
            <TicketThreadPreviewPanel
              ticketId={threadTicketPreviewId}
              employees={employees}
              onClose={() => setThreadTicketPreviewThreadId(null)}
            />
          ) : null}
          <DetailHeader
            title="Threads"
            meta={plural(threads.length, 'conversation')}
            onClose={close}
          />
          <DetailBody>
            {threads.length === 0 ? (
              <SubviewState
                state="empty"
                title="No conversations yet"
                description="Select someone in the team list to send the first message."
              />
            ) : (
              groupThreads(threads).map((group) => (
                <DetailSection key={group.title} title={group.title}>
                  <ThreadList
                    threads={group.threads}
                    employees={employees}
                    activeThreadId={effectiveThreadId}
                    onSelectThread={handleSelectThread}
                  />
                </DetailSection>
              ))
            )}
          </DetailBody>
        </>
      );
    }

    if (viewingCopilotThread && effectiveThreadId) {
      return (
        <>
          <DetailHeader
            title={activeThread?.subject ?? 'Copilot'}
            meta={copilotSummary(copilotResult, copilotSteps.length)}
            actions={threadsPad}
            onClose={close}
          />
          {memory}
          <MessageList
            messages={messages}
            streamingText=""
            isStreaming={false}
            employeeName="Copilot"
            isAgentThread
            employees={employees}
          />
          {copilotResult?.kind === 'failed' ? (
            <ReadOnlyNote fault>{copilotResult.payload.message}</ReadOnlyNote>
          ) : (
            <ReadOnlyNote>Copilot transcript is read only in the drawer.</ReadOnlyNote>
          )}
        </>
      );
    }

    if (viewingAgentThread && effectiveThreadId) {
      return (
        <>
          <DetailHeader
            title={agentThreadNames}
            meta="A conversation between employees."
            actions={threadsPad}
            onClose={close}
          />
          {memory}
          <MessageList
            messages={messages}
            streamingText={agentStreamText}
            isStreaming={agentIsStreaming}
            employeeName={agentStreamName}
            isAgentThread
            employees={employees}
          />
          <ReadOnlyNote>You are observing. Employees write here, you cannot.</ReadOnlyNote>
        </>
      );
    }

    if (!employee) return null;
    const { lamp } = employeeStatus(displayStatus);
    return (
      <>
        <DetailHeader
          title={employee.name}
          meta={
            <>
              <Lamp label={lamp.label} tone={lamp.tone} />
              <span>{employee.title}</span>
            </>
          }
          actions={threadsPad}
          onClose={close}
        />
        {memory}
        <MessageList
          messages={messages}
          streamingText={live?.currentStream ?? ''}
          isStreaming={isThinking}
          employeeName={employee.name}
        />
        {turnFailure ? (
          <div className="shrink-0 px-8 pb-4">
            <TurnFailureNotice employeeName={employee.name} error={turnFailure.error} />
          </div>
        ) : null}
        <Composer
          key={employee.id}
          recipient={employee.name}
          onSend={handleSend}
          onQueue={handleQueue}
          onStop={handleStop}
          queuedCount={queuedCount}
          isBusy={isDirectMessageBusy}
          queueMode={shouldQueueSend}
          stopPending={canStopCurrentReply && stopMutation.isPending}
          error={sendMutation.error}
        />
      </>
    );
  }

  return (
    <DetailSheet open onClose={close} label="Chat" description="Conversations in this workspace.">
      {panel()}
    </DetailSheet>
  );
}
