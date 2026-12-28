/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { DashboardEvent, TelemetryRecentRunRow } from '@team-x/shared-types';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CopilotSidebar } from '../copilot/copilot-sidebar.js';

import { ChatDrawer } from './chat-drawer.js';
import { CopilotTranscript } from './transcripts.js';

import { useDashboardAgentRuns } from '@/hooks/use-dashboard-agent-runs.js';
import { useAppStore } from '@/store/app-store.js';
import { installBridge, message, renderView, thread } from '@/test/harness';

const NOTE = 'Copilot transcript is read only in the drawer.';

const run = (runId: string, over: Partial<TelemetryRecentRunRow> = {}) =>
  ({
    runId,
    threadId: 'th-1',
    threadSubject: 'Why is Atlas late?',
    status: 'running',
    costUsd: '0',
    costStatus: 'known',
    startedAt: 1,
    endedAt: null,
    ...over,
  }) as TelemetryRecentRunRow;

const stop = vi.fn();
const ask = vi.fn();
const recentRuns = vi.fn();
let bridge: ReturnType<typeof installBridge>;

beforeEach(() => {
  stop.mockReset().mockResolvedValue({ stopped: true });
  ask.mockReset();
  recentRuns.mockReset().mockResolvedValue([]);
  bridge = installBridge({
    command: { stop },
    copilot: { ask, insights: async () => ({ insights: [], nextCursor: null }) },
    telemetry: { recentRuns },
    chat: { list: async () => [message()], listThreads: async () => [thread({ id: 'th-1' })] },
    employees: { list: async () => [] },
  });
  useAppStore.setState({ companyId: 'co-1' });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

const emit = (type: DashboardEvent['type'], payload: object, companyId = 'co-1') =>
  bridge.emit({ type, companyId, createdAt: Date.now(), payload });
const ended = (runId: string, over: object = {}) =>
  emit('agentic.failed', {
    runId,
    threadId: 'th-1',
    reason: 'canceled',
    message: 'Canceled by the user.',
    totalSteps: 0,
    ...over,
  });

const open = () =>
  renderView(<CopilotTranscript threadId="th-1" thread={undefined} employees={[]} />);
const stopKey = () => screen.findByRole('button', { name: 'Stop agentic run' });
const noStopKey = () => screen.queryByRole('button', { name: 'Stop agentic run' }) === null;

describe('a Copilot run in Chat', () => {
  it('can be stopped, and the note comes back when it has ended', async () => {
    recentRuns.mockResolvedValue([run('r-1')]);
    open();
    await userEvent.click(await stopKey());
    expect(stop).toHaveBeenCalledExactlyOnceWith({ runId: 'r-1' });
    expect(screen.getByText('The Copilot is working.')).toBeVisible();
    expect(screen.queryByText(NOTE)).toBeNull();

    ended('r-1');
    await waitFor(() => expect(noStopKey()).toBe(true));
    expect(screen.queryByText('The Copilot is working.')).toBeNull();
    // A stop is no fault: the header says it, and the footer has its usual note.
    expect(screen.getByText('Stopped before it finished.')).toBeVisible();
    expect(screen.getByText(NOTE)).toBeVisible();
    expect(screen.queryByText('Canceled by the user.')).toBeNull();
  });

  it('says why it failed when nobody stopped it', async () => {
    recentRuns.mockResolvedValue([run('r-1')]);
    open();
    await stopKey();
    ended('r-1', { reason: 'provider_error', message: 'The provider is overloaded.' });
    expect(await screen.findByText('The provider is overloaded.')).toBeVisible();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(noStopKey()).toBe(true);
  });

  it('has nothing to stop when no run is going', async () => {
    recentRuns.mockResolvedValue([run('r-1', { status: 'success', endedAt: 2 })]);
    open();
    await waitFor(() => expect(recentRuns).toHaveBeenCalled());
    expect(await screen.findByText(NOTE)).toBeVisible();
    expect(noStopKey()).toBe(true);
  });

  it('offers no Stop for a run of another conversation or another workspace', async () => {
    recentRuns.mockResolvedValue([run('r-other', { threadId: 'th-2' })]);
    open();
    await waitFor(() => expect(recentRuns).toHaveResolved());
    emit('command.executed', { runId: 'r-new', threadId: 'th-3', rawText: 'x' });
    emit('command.executed', { runId: 'r-away', threadId: 'th-1', rawText: 'x' }, 'co-2');
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(noStopKey()).toBe(true);
    expect(screen.getByText(NOTE)).toBeVisible();
  });

  it('stops the newest of two runs, and stays while the other one goes on', async () => {
    recentRuns.mockResolvedValue([
      run('r-new', { startedAt: 5 }),
      run('r-old', { startedAt: 1 }),
      run('r-other', { startedAt: 9, threadId: 'th-2' }),
    ]);
    open();
    // A step of the older run does not make it the newest.
    await stopKey();
    emit('agent.step', { runId: 'r-old', threadId: 'th-1', stepIndex: 0, kind: 'plan' });
    await userEvent.click(await stopKey());
    expect(stop).toHaveBeenLastCalledWith({ runId: 'r-new' });

    ended('r-new');
    await userEvent.click(await stopKey());
    expect(stop).toHaveBeenLastCalledWith({ runId: 'r-old' });
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('says so when it could not be stopped', async () => {
    recentRuns.mockResolvedValue([run('r-1')]);
    stop.mockRejectedValueOnce(new Error('The app is closing.'));
    open();
    await userEvent.click(await stopKey());
    expect(await screen.findByRole('alert')).toHaveTextContent('The app is closing.');

    stop.mockResolvedValueOnce({ stopped: false });
    await userEvent.click(await stopKey());
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The run did not stop. It may have ended already.',
      ),
    );
    await userEvent.click(await stopKey());
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('can be stopped before its first step, also right after the dashboard read its runs', async () => {
    function Dashboard({ children }: { children?: React.ReactNode }) {
      const { runs } = useDashboardAgentRuns('co-1');
      return (
        <>
          <p>{`${runs.length} on the dashboard`}</p>
          {children}
        </>
      );
    }
    const { rerender } = renderView(<Dashboard />);
    await waitFor(() => expect(recentRuns).toHaveResolvedTimes(1));

    recentRuns.mockResolvedValue([run('r-1')]);
    rerender(
      <Dashboard>
        <CopilotTranscript threadId="th-1" thread={undefined} employees={[]} />
      </Dashboard>,
    );
    await userEvent.click(await stopKey());
    expect(stop).toHaveBeenCalledWith({ runId: 'r-1' });
  });

  it('is the one of the conversation in view when another one opens in its place', async () => {
    recentRuns.mockResolvedValue([run('r-1')]);
    const { rerender } = open();
    await stopKey();

    recentRuns.mockResolvedValue([run('r-2', { threadId: 'th-2' }), run('r-1')]);
    rerender(<CopilotTranscript threadId="th-2" thread={undefined} employees={[]} />);
    await userEvent.click(await stopKey());
    expect(stop).toHaveBeenCalledExactlyOnceWith({ runId: 'r-2' });
  });
});

it('stops a question to the Copilot from the transcript it opens', async () => {
  ask.mockImplementation(async () => {
    recentRuns.mockResolvedValue([run('r-ask')]);
    return { runId: 'r-ask', threadId: 'th-1' };
  });
  useAppStore.setState({ copilotSidebarOpen: true });
  renderView(
    <>
      <CopilotSidebar />
      <ChatDrawer employees={[]} />
    </>,
  );
  await userEvent.type(await screen.findByLabelText('Ask the Copilot'), 'Why is Atlas late?');
  await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
  await userEvent.click(await stopKey());
  expect(stop).toHaveBeenCalledExactlyOnceWith({ runId: 'r-ask' });
});
