import type { Employee, Thread, Ticket } from '@team-x/shared-types';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  type BoardQueueReadState,
  MAX_VISIBLE_ITEMS,
  isItemUnread,
  parseLabels,
  readQueueState,
  threadHasBoardAudience,
  ticketNeedsBoardAttention,
  writeQueueState,
} from './board-queue-unread.js';

import { Glass, LatchPad, PlateTitle, Screws, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useBoardQueueEventSync } from '@/hooks/use-board-queue-events.js';
import { useThreadList } from '@/hooks/use-chat.js';
import { useEmployees } from '@/hooks/use-employees.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { formatRelative, humanize } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

type BoardQueueItem =
  | {
      kind: 'message';
      id: string;
      title: string;
      description: string;
      timestamp: number;
      thread: Thread;
      employeeId: string | null;
    }
  | {
      kind: 'ticket';
      id: string;
      title: string;
      description: string;
      timestamp: number;
      ticket: Ticket;
    };

function employeeNameMap(employees: Employee[]): Map<string, string> {
  return new Map(employees.map((employee) => [employee.id, employee.name]));
}

function threadEmployeeId(thread: Thread): string | null {
  return thread.members.find((member) => member.memberKind === 'employee')?.memberId ?? null;
}

function threadTitle(thread: Thread, employeeNames: Map<string, string>): string {
  if (thread.subject && thread.subject.trim().length > 0) return thread.subject;

  const names = thread.members
    .filter((member) => member.memberKind === 'employee')
    .map((member) => employeeNames.get(member.memberId) ?? member.memberId.slice(0, 8));

  if (names.length === 0) return 'Board message';
  if (names.length <= 2) return `Message from ${names.join(' and ')}`;
  return `Message from ${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

function ticketDescription(ticket: Ticket): string {
  return [
    humanize(ticket.status),
    `${ticket.priority} priority`,
    ...parseLabels(ticket.labelsJson).slice(0, 2),
  ].join(', ');
}

function makeBoardItems(
  threads: Thread[],
  tickets: Ticket[],
  employees: Employee[],
): BoardQueueItem[] {
  const names = employeeNameMap(employees);

  const messageItems: BoardQueueItem[] = threads.filter(threadHasBoardAudience).map((thread) => ({
    kind: 'message',
    id: thread.id,
    title: threadTitle(thread, names),
    description: thread.kind === 'ticket' ? 'Ticket discussion' : 'Waiting in Chat',
    timestamp: thread.lastMessageAt ?? thread.createdAt,
    thread,
    employeeId: threadEmployeeId(thread),
  }));

  const ticketItems: BoardQueueItem[] = tickets.filter(ticketNeedsBoardAttention).map((ticket) => ({
    kind: 'ticket',
    id: ticket.id,
    title: ticket.title,
    description: ticketDescription(ticket),
    timestamp: ticket.updatedAt,
    ticket,
  }));

  return [...messageItems, ...ticketItems]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_VISIBLE_ITEMS);
}

export function BoardMessageQueue() {
  const companyId = useAppStore((state) => state.companyId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const openThread = useAppStore((state) => state.openThread);
  const setActiveTicketId = useAppStore((state) => state.setActiveTicketId);
  const { data: threads = [], refetch: refetchThreads } = useThreadList(companyId);
  const { data: tickets = [], refetch: refetchTickets } = useTickets(companyId);
  const { data: employees = [] } = useEmployees(companyId);
  const [open, setOpen] = useState(false);
  const [readState, setReadState] = useState<BoardQueueReadState>(() => readQueueState(companyId));
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setReadState(readQueueState(companyId));
  }, [companyId]);

  useBoardQueueEventSync(companyId);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const items = useMemo(
    () => makeBoardItems(threads, tickets, employees),
    [threads, tickets, employees],
  );
  const unreadCount = items.filter((item) => isItemUnread(item, readState)).length;
  const hasUnread = unreadCount > 0;

  function commitReadState(next: BoardQueueReadState): void {
    setReadState(next);
    writeQueueState(companyId, next);
  }

  function markItemChecked(item: BoardQueueItem): void {
    const next: BoardQueueReadState = {
      ...readState,
      threads: { ...readState.threads },
      tickets: { ...readState.tickets },
    };

    if (item.kind === 'message') {
      next.threads[item.id] = Math.max(next.threads[item.id] ?? 0, item.timestamp);
    } else {
      next.tickets[item.id] = Math.max(next.tickets[item.id] ?? 0, item.timestamp);
    }

    commitReadState(next);
  }

  function markAllChecked(): void {
    const next: BoardQueueReadState = {
      checkedAllBefore: Date.now(),
      threads: { ...readState.threads },
      tickets: { ...readState.tickets },
    };

    for (const item of items) {
      if (item.kind === 'message') next.threads[item.id] = item.timestamp;
      else next.tickets[item.id] = item.timestamp;
    }

    commitReadState(next);
  }

  function handleRefresh(): void {
    void refetchThreads();
    void refetchTickets();
  }

  function handleOpenItem(item: BoardQueueItem): void {
    markItemChecked(item);
    setOpen(false);

    if (item.kind === 'message') {
      setActiveView('chat');
      openThread({
        threadId: item.thread.id,
        isAgentThread: false,
        isCopilotThread: item.thread.isSystemAgent === true,
        employeeId: item.employeeId,
      });
      return;
    }

    setActiveView('tickets');
    setActiveTicketId(item.ticket.id);
  }

  return (
    <div ref={rootRef} className="relative" data-board-message-queue="">
      <LatchPad
        on={open}
        onClick={() => setOpen((current) => !current)}
        aria-label={
          hasUnread ? `Open Board Message Queue, ${unreadCount} unread` : 'Open Board Message Queue'
        }
        aria-expanded={open}
        data-board-message-queue-button=""
      >
        Queue
        {hasUnread ? (
          <span className="ml-2 tabular-nums" data-board-queue-count="" aria-live="polite">
            {unreadCount}
          </span>
        ) : null}
      </LatchPad>

      {open ? (
        <section
          aria-label="Board message queue"
          className="plate plate-raised absolute right-0 top-[calc(100%+0.75rem)] z-50 flex w-[28rem] max-w-[calc(100vw-2rem)] animate-panel-in flex-col gap-4 px-8 py-4"
          data-board-message-queue-panel=""
        >
          <Screws />
          <PlateTitle title="Waiting for you" note={hasUnread ? `${unreadCount} new` : undefined}>
            <Button
              variant="outline"
              size="xs"
              onClick={() => setOpen(false)}
              aria-label="Close Board Message Queue"
            >
              Close
            </Button>
          </PlateTitle>

          {items.length === 0 ? (
            <SubviewState
              state="empty"
              title="Nothing is waiting"
              description="Employee messages, blocked tickets and review requests show up here."
            />
          ) : (
            <Glass className="max-h-[26rem] divide-y divide-hairline overflow-y-auto">
              {items.map((item) => {
                const unread = isItemUnread(item, readState);
                return (
                  <button
                    key={`${item.kind}:${item.id}`}
                    type="button"
                    onClick={() => handleOpenItem(item)}
                    className="display-row items-start"
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          'block truncate text-body-sm',
                          unread ? 'glow' : 'text-muted-foreground',
                        )}
                      >
                        {item.title}
                      </span>
                      <span className="block truncate text-caption text-muted-foreground">
                        {item.kind === 'message' ? 'Message' : 'Ticket'}. {item.description}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-caption text-muted-foreground">
                      <span className="block">{formatRelative(item.timestamp)}</span>
                      {unread ? <span className="block text-hold">New</span> : null}
                    </span>
                  </button>
                );
              })}
            </Glass>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" size="xs" onClick={handleRefresh}>
              Refresh
            </Button>
            <Button variant="outline" size="xs" onClick={markAllChecked} disabled={!hasUnread}>
              Mark all read
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
