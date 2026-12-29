/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BoardMessageQueue } from './board-message-queue';

import { formatDateTime } from '@/lib/format';
import { useAppStore } from '@/store/app-store';
import { employee, installBridge, renderView, scheduleEntry, thread, ticket } from '@/test/harness';

const listThreads = vi.fn();

function setup() {
  const bridge = installBridge({
    chat: { listThreads },
    tickets: { list: async () => [ticket({ status: 'blocked' }), ticket({ id: 'tick-2' })] },
    employees: { list: async () => [employee()] },
  });
  useAppStore.setState({ companyId: 'co-1' });
  renderView(<BoardMessageQueue />);
  return bridge;
}

const pad = (name: RegExp) => screen.findByRole('button', { name });

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
  listThreads.mockReset().mockResolvedValue([thread()]);
});

describe('BoardMessageQueue', () => {
  it('counts what is new: messages to you and tickets that need you', async () => {
    setup();
    await userEvent.click(await pad(/Open Board Message Queue, 2 unread/));
    expect(await screen.findByText('Message from Ada Reyes')).toBeInTheDocument();
    expect(screen.getAllByText('New')).toHaveLength(2);
  });

  it('never names someone by their id', async () => {
    listThreads.mockResolvedValue([
      thread({
        members: [
          { memberId: 'user', memberKind: 'user' },
          { memberId: 'emp-0123456789', memberKind: 'employee' },
        ],
      } as Parameters<typeof thread>[0]),
    ]);
    setup();
    await userEvent.click(await pad(/Open Board Message Queue/));
    expect(await screen.findByText('Message from Former employee')).toBeInTheDocument();
  });

  it('opens a message in Chat and marks it read', async () => {
    setup();
    await userEvent.click(await pad(/2 unread/));
    await userEvent.click(await pad(/Message from Ada Reyes/));
    expect(useAppStore.getState()).toMatchObject({
      activeView: 'chat',
      activeThreadId: 'thread-1',
      selectedEmployeeId: 'emp-ada',
    });
    expect(await pad(/1 unread/)).toBeInTheDocument();
  });

  it('opens a ticket on the board', async () => {
    setup();
    await userEvent.click(await pad(/2 unread/));
    await userEvent.click(await pad(/Fix the login page/));
    expect(useAppStore.getState()).toMatchObject({
      activeView: 'tickets',
      activeTicketId: 'tick-1',
    });
  });

  it('marks everything read, and closes on Escape', async () => {
    setup();
    await userEvent.click(await pad(/2 unread/));
    await userEvent.click(await pad(/Mark all read/));
    expect(screen.queryByText('New')).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Board message queue' })).toBeNull();
    expect(await pad(/^Open Board Message Queue$/)).toBeInTheDocument();
  });

  it('looks again when an employee writes', async () => {
    const bridge = setup();
    await pad(/2 unread/);
    listThreads.mockResolvedValue([
      thread(),
      thread({ id: 'thread-2', lastMessageAt: 1_700_000_100_000 }),
    ]);
    bridge.emit({ type: 'message.persisted', companyId: 'co-1' });
    await waitFor(async () => expect(await pad(/3 unread/)).toBeInTheDocument());
  });
});

describe('reminders in the queue', () => {
  const NOON = new Date(2026, 11, 28, 12, 0).getTime();
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const shown = (at: number) => formatDateTime(at).replace(/\s+/g, ' ');

  function open(entries: ReturnType<typeof scheduleEntry>[]) {
    const bridge = installBridge({
      chat: { listThreads: async () => [] },
      tickets: { list: async () => [] },
      employees: { list: async () => [] },
      schedule: { list: async () => [...entries] },
    });
    useAppStore.setState({ companyId: 'co-1' });
    renderView(<BoardMessageQueue />);
    return bridge;
  }

  beforeEach(() => void vi.useFakeTimers({ now: NOON, shouldAdvanceTime: true }));
  afterEach(() => void vi.useRealTimers());

  it('shows a reminder at its time, without a reload, and opens its entry', async () => {
    open([
      scheduleEntry({ startsAt: NOON + 3 * HOUR, reminderAt: NOON + 2 * HOUR }),
      scheduleEntry({ id: 'item-2', title: 'Call the bank', reminderAt: NOON + 90 * 24 * HOUR }),
    ]);
    await later(2 * HOUR - MINUTE);
    expect(await pad(/^Open Board Message Queue$/)).toBeInTheDocument();

    await later(MINUTE);
    fireEvent.click(await pad(/1 unread/));
    const row = await pad(/Review the launch/);
    expect(row).toHaveTextContent(`Reminder. Planned for ${shown(NOON + 3 * HOUR)}`);
    expect(screen.queryByText('Call the bank')).toBeNull();

    fireEvent.click(row);
    expect(useAppStore.getState()).toMatchObject({
      activeView: 'projects',
      projectsSubview: 'schedule',
      activeScheduleItemId: 'item-1',
    });
    fireEvent.click(await pad(/^Open Board Message Queue$/));
    expect(await screen.findByText('Nothing is waiting')).toBeInTheDocument();
    expect(screen.queryByText('Review the launch')).toBeNull();
  });

  it('shows a reminder from the time the computer slept within a minute of waking', async () => {
    open([scheduleEntry({ reminderAt: NOON + HOUR })]);
    await later(MINUTE);
    expect(await pad(/^Open Board Message Queue$/)).toBeInTheDocument();
    // Asleep, the clock goes on and the timers stand still.
    vi.setSystemTime(NOON + 2 * HOUR);
    await later(MINUTE);
    expect(await pad(/1 unread/)).toBeInTheDocument();
  });

  it('goes by the clock again after it was set back', async () => {
    const entries = [scheduleEntry({ reminderAt: NOON + HOUR })];
    const bridge = open(entries);
    await later(2 * HOUR);
    expect(await pad(/1 unread/)).toBeInTheDocument();

    vi.setSystemTime(NOON);
    entries.push(
      scheduleEntry({ id: 'item-2', title: 'Call the bank', reminderAt: NOON + 30 * MINUTE }),
    );
    bridge.emit({ type: 'schedule.created', companyId: 'co-1' });
    await later(MINUTE / 60);
    expect(await pad(/^Open Board Message Queue$/)).toBeInTheDocument();
    await later(30 * MINUTE);
    fireEvent.click(await pad(/1 unread/));
    expect(await pad(/Call the bank/)).toBeInTheDocument();
  });

  it('shows what came due while the app was closed, also with a read state from before', async () => {
    localStorage.setItem(
      'teamx.boardQueue.v1.co-1',
      JSON.stringify({ checkedAllBefore: 0, threads: {}, tickets: {} }),
    );
    open([scheduleEntry({ startsAt: NOON - HOUR, reminderAt: NOON - 2 * HOUR })]);
    fireEvent.click(await pad(/1 unread/));
    const row = await pad(/Review the launch/);
    expect(row).toHaveTextContent(`Reminder. Planned for ${shown(NOON - HOUR)}`);
    fireEvent.click(screen.getByRole('button', { name: /Mark all read/ }));
    expect(await screen.findByText('Nothing is waiting')).toBeInTheDocument();
  });
});
