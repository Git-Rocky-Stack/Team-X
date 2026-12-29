/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { AuditEvent, DashboardEvent, MeetingDetail, TicketDetail } from '@team-x/shared-types';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuditView } from './audit/audit-view.js';
import { ChatDrawer } from './chat/chat-drawer.js';
import { ChatView } from './chat/chat-view.js';
import { CommandsView } from './dashboard/commands-view.js';
import { TimelineView } from './dashboard/timeline-view.js';
import { MeetingDetailPanel } from './meetings/meeting-detail.js';
import { EmployeeTelemetry } from './telemetry/employee-telemetry.js';
import { TicketDetailPanel } from './tickets/ticket-detail.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, message, renderView, thread, ticket } from '@/test/harness';

const ada = employee();
const iris = employee({ id: 'emp-iris', name: 'Iris Vale', title: 'Ops Lead', status: 'fired' });
const copilot = employee({ id: 'system-agent', name: 'Copilot', title: 'Copilot' });
const staff = [ada];
const written = message({ id: 'm-iris', authorId: iris.id, authorKind: 'employee' });
const withIris = thread({
  id: 'thread-iris',
  members: [
    { memberId: 'user', memberKind: 'user' },
    { memberId: iris.id, memberKind: 'employee' },
  ],
} as Parameters<typeof thread>[0]);

beforeEach(() => {
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  installBridge({
    employees: {
      list: async (
        _companyId: string,
        options?: { includeFired?: boolean; includeCopilot?: boolean },
      ) => [
        ...(options?.includeFired ? [ada, iris] : staff),
        ...(options?.includeCopilot ? [copilot] : []),
      ],
    },
    audit: {
      list: async () => [
        {
          id: 'a1',
          eventType: 'ticket.created',
          actorId: iris.id,
          actorKind: 'employee',
          payloadJson: '{}',
          createdAt: 1,
        } as AuditEvent,
      ],
      stats: async () => ({ totalEvents: 1, eventsToday: 0, topEventTypes: [] }),
    },
    events: {
      list: async () => ({
        events: [
          {
            id: 'e1',
            type: 'ticket.created',
            actorId: iris.id,
            actorKind: 'employee',
            payload: {},
            createdAt: 1,
          } as unknown as DashboardEvent,
        ],
        nextCursor: null,
      }),
    },
    command: {
      history: async () => [
        { id: 'c1', actorId: iris.id, inputText: 'hire', status: 'success', executedAt: 'x' },
      ],
    },
    chat: { listThreads: async () => [withIris], list: async () => [written] },
    tickets: {
      get: async () =>
        ({ ...ticket(), participants: [], messages: [written] }) as unknown as TicketDetail,
    },
    meetings: {
      get: async () =>
        ({
          id: 'meet-1',
          companyId: 'co-1',
          agenda: 'Standup',
          status: 'ended',
          attendees: [],
          messages: [written],
          chair: null,
        }) as unknown as MeetingDetail,
    },
    telemetry: {
      employeeStats: async () => [
        {
          employeeId: iris.id,
          totalRuns: 1,
          totalTokens: 1,
          avgLatencyMs: 1,
          costUsd: '0',
          totalToolCalls: 0,
        },
      ],
    },
  });
  useAppStore.setState({ companyId: 'co-1' });
});

describe('someone who was fired keeps their name in past work', () => {
  it.each([
    ['audit', <AuditView key="v" companyId="co-1" employees={staff} />],
    ['timeline', <TimelineView key="v" companyId="co-1" employees={staff} />],
    ['commands', <CommandsView key="v" companyId="co-1" />],
    ['conversations', <ChatView key="v" companyId="co-1" employees={staff} />],
    ['a ticket', <TicketDetailPanel key="v" ticketId="tick-1" employees={staff} />],
    ['a meeting', <MeetingDetailPanel key="v" meetingId="meet-1" employees={staff} />],
    ['telemetry', <EmployeeTelemetry key="v" companyId="co-1" kindFilter="all" />],
  ])('%s', async (_name, view) => {
    renderView(view);
    expect((await screen.findAllByText(/Iris Vale/)).length).toBeGreaterThan(0);
    // Named, but no longer someone to pick.
    expect(screen.queryByRole('option', { name: /Iris Vale/ })).toBeNull();
  });

  it('and their conversation can still be read, not answered', async () => {
    useAppStore.getState().openThread({
      threadId: withIris.id,
      isAgentThread: false,
      isCopilotThread: false,
      employeeId: iris.id,
    });
    renderView(<ChatDrawer employees={staff} />);
    const drawer = within(await screen.findByRole('dialog'));
    expect(await drawer.findByText(written.content)).toBeInTheDocument();
    expect(drawer.getByText(/Iris Vale was fired/)).toBeInTheDocument();
    expect(drawer.queryByRole('textbox')).toBeNull();
  });
});

describe('the Copilot is called by its name in past work', () => {
  const byCopilot = { actorId: copilot.id, actorKind: 'employee' };
  const said = message({ id: 'm-copilot', authorId: copilot.id, authorKind: 'employee' });
  const itsThread = thread({
    id: 'thread-copilot',
    subject: null,
    members: [{ memberId: copilot.id, memberKind: 'employee' }],
  } as Parameters<typeof thread>[0]);

  beforeEach(() => {
    installBridge({
      employees: {
        list: async (_companyId: string, options?: { includeCopilot?: boolean }) =>
          options?.includeCopilot ? [ada, copilot] : staff,
      },
      audit: {
        list: async () => [
          {
            id: 'a1',
            eventType: 'ticket.created',
            payloadJson: '{}',
            createdAt: 1,
            ...byCopilot,
          } as AuditEvent,
        ],
        stats: async () => ({ totalEvents: 1, eventsToday: 0, topEventTypes: [] }),
      },
      events: {
        list: async () => ({
          events: [
            {
              id: 'e1',
              type: 'ticket.created',
              payload: {},
              createdAt: 1,
              ...byCopilot,
            } as unknown as DashboardEvent,
          ],
          nextCursor: null,
        }),
      },
      chat: { listThreads: async () => [itsThread], list: async () => [said] },
      telemetry: {
        employeeStats: async () => [
          {
            employeeId: copilot.id,
            totalRuns: 1,
            totalTokens: 1,
            avgLatencyMs: 1,
            costUsd: '0',
            totalToolCalls: 0,
          },
        ],
      },
    } as Parameters<typeof installBridge>[0]);
    useAppStore.setState({ companyId: 'co-1' });
  });

  it.each([
    ['audit', <AuditView key="v" companyId="co-1" employees={staff} />],
    ['timeline', <TimelineView key="v" companyId="co-1" employees={staff} />],
    ['conversations', <ChatView key="v" companyId="co-1" employees={staff} />],
    ['telemetry', <EmployeeTelemetry key="v" companyId="co-1" kindFilter="all" />],
  ])('%s', async (_name, view) => {
    renderView(view);
    expect((await screen.findAllByText('Copilot')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/former employee/i)).toBeNull();
    expect(screen.queryByText(copilot.id)).toBeNull();
  });

  it('and above each of its answers', async () => {
    useAppStore.getState().openThread({
      threadId: itsThread.id,
      isAgentThread: false,
      isCopilotThread: true,
      employeeId: null,
    });
    renderView(<ChatDrawer employees={staff} />);
    const answer = await screen.findByText(said.content);
    await waitFor(() =>
      expect(answer.parentElement?.parentElement).toHaveTextContent(`Copilot${said.content}`),
    );
  });
});
