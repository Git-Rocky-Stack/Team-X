/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Company } from '@team-x/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MissionControlDashboard } from './mission-control-dashboard.js';

import { useAppStore } from '@/store/app-store.js';
import { company, employee, installBridge, renderView, ticket } from '@/test/harness';

const update = vi.fn();
const recentRuns = vi.fn();

function setup({
  companyId = 'co-1' as string | null,
  settings = {} as Company['settings'],
  listTickets = async (): Promise<unknown> => [
    ticket({ status: 'blocked' }),
    ticket({ id: 'tick-2' }),
  ],
  ...props
}: {
  companyId?: string | null;
  settings?: Company['settings'];
  listTickets?: () => Promise<unknown>;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
} = {}) {
  update.mockReset().mockResolvedValue(undefined);
  recentRuns.mockReset().mockResolvedValue([]);
  const bridge = installBridge({
    tickets: { list: listTickets },
    companies: { update, list: async () => [company({ settings })] },
    telemetry: { recentRuns },
    approvals: { list: async () => [] },
  });
  const { container } = renderView(
    <MissionControlDashboard
      companyId={companyId}
      company={companyId ? company({ settings }) : null}
      employees={[employee()]}
      {...props}
    />,
  );
  const panel = (id: string) =>
    container.querySelector<HTMLElement>(`[data-dashboard-panel="${id}"]`);
  return { ...bridge, panel };
}

describe('MissionControlDashboard', () => {
  it('waits for a workspace and for the roster, and can retry it', async () => {
    setup({ companyId: null });
    expect(screen.getByText('No workspace selected')).toBeInTheDocument();
    setup({ isLoading: true });
    expect(screen.getByText('Loading Mission Control')).toBeInTheDocument();
    const onRetry = vi.fn();
    setup({ isError: true, onRetry });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('counts the work, and each count opens what it counts', async () => {
    setup();
    const blocked = await screen.findByRole('button', { name: /Blocked.*1.*Tickets need help/ });
    await userEvent.click(blocked);
    expect(useAppStore.getState().activeView).toBe('tickets');

    await userEvent.click(screen.getByRole('button', { name: /^Approvals/ }));
    expect(useAppStore.getState()).toMatchObject({
      activeView: 'autonomy',
      autonomySubview: 'approvals',
    });
  });

  it('counts the tickets that nobody on the team has', async () => {
    setup({
      listTickets: async () => [
        ticket({ status: 'blocked', assigneeId: null }),
        ticket({ id: 'tick-2', status: 'open', assigneeId: 'emp-who-left' }),
      ],
    });
    expect(
      await screen.findByRole('button', { name: /Blocked.*1.*Tickets need help/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Open work/ })).toHaveAccessibleName(
      /2.*2 unassigned/,
    );
    expect(screen.queryByText('Nothing is stuck')).toBeNull();
  });

  it('counts an employee at work as a live run, but nobody from another company', async () => {
    const { emit } = setup();
    expect(await screen.findByRole('button', { name: /Live runs.*0.*None/ })).toBeInTheDocument();
    act(() =>
      useAppStore.setState({
        turns: {
          'thread-1': { employeeId: 'emp-ada', text: '', from: 0, messageId: null },
          'thread-2': { employeeId: 'emp-elsewhere', text: '', from: 0, messageId: null },
        },
      }),
    );
    const liveRuns = () => screen.getByRole('button', { name: /^Live runs/ });
    expect(liveRuns()).toHaveAccessibleName(/1.*In progress/);
    emit({
      type: 'command.executed',
      companyId: 'co-1',
      createdAt: 1_700_000_000_000,
      payload: { runId: 'run-1', threadId: 'thread-3', rawText: 'Plan the week' },
    } as never);
    expect(liveRuns()).toHaveAccessibleName(/2.*In progress/);

    await userEvent.click(liveRuns());
    expect(useAppStore.getState().dashboardSubview).toBe('stream');
  });

  it('does not show a number it does not have', async () => {
    setup({ listTickets: () => Promise.reject(new Error('locked')) });
    expect(await screen.findByRole('button', { name: /Blocked.*Unknown/ })).toBeInTheDocument();
  });

  it('keeps a failure inside its own panel', async () => {
    const listTickets = vi.fn().mockRejectedValueOnce(new Error('The database is locked.'));
    listTickets.mockResolvedValue([ticket()]);
    const { panel } = setup({ listTickets });
    const queues = () => panel('employee-queues') as HTMLElement;
    expect(await within(queues()).findByText('The database is locked.')).toBeInTheDocument();
    expect(panel('agent-runs')).toHaveAttribute('data-dashboard-panel-state', 'agent-runs-empty');

    await userEvent.click(within(queues()).getByRole('button', { name: 'Retry' }));
    await userEvent.click(
      await within(queues()).findByRole('button', { name: 'Open chat with Ada Reyes' }),
    );
    expect(useAppStore.getState().selectedEmployeeId).toBe('emp-ada');
  });

  it('follows a run while it is in flight', async () => {
    const { emit, panel } = setup();
    await waitFor(() =>
      expect(panel('agent-runs')).toHaveAttribute('data-dashboard-panel-state', 'agent-runs-empty'),
    );
    emit({
      type: 'command.executed',
      companyId: 'co-1',
      createdAt: 1_700_000_000_000,
      payload: { runId: 'run-1', threadId: 'thread-1', rawText: 'Plan the week' },
    } as never);
    expect(within(panel('agent-runs') as HTMLElement).getByText('Running')).toBeInTheDocument();
  });

  it('hides a panel and saves that with the company', async () => {
    setup({ settings: { mission: 'Ship weekly.' } });
    expect(screen.getByText('Ship weekly.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide Agent Runs panel' }));
    expect(update).toHaveBeenCalledExactlyOnceWith({
      companyId: 'co-1',
      settings: {
        dashboardLayout: { version: 1, showAgentRuns: false, showEmployeeQueues: true },
      },
    });
  });

  it('says when the layout could not be saved', async () => {
    setup();
    update.mockRejectedValue(new Error('Disk full.'));
    await userEvent.click(screen.getByRole('button', { name: 'Hide Agent Runs panel' }));
    expect(await screen.findByText('Disk full.')).toHaveAttribute('role', 'alert');
  });

  it('offers a reset only when the layout was changed', async () => {
    setup();
    expect(screen.queryByRole('button', { name: /Reset dashboard layout/ })).toBeNull();
    const { panel } = setup({
      settings: {
        dashboardLayout: { version: 1, showAgentRuns: false, showEmployeeQueues: true },
      },
    });
    expect(panel('agent-runs')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Reset dashboard layout/ }));
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          dashboardLayout: { version: 1, showAgentRuns: true, showEmployeeQueues: true },
        }),
      }),
    );
  });
});
