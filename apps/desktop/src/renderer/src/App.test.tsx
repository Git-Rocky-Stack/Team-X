/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import App from './App.js';

import { useAppStore } from '@/store/app-store.js';
import { company, employee, installBridge, renderApp } from '@/test/harness';

/** Seen before, so the user guide does not open by itself. */
const settings = { userGuide: { welcomeDismissedAt: '2026-01-01' } };
const create = vi.fn();
const calls = {
  meetings: vi.fn(async () => []),
  goals: vi.fn(async () => []),
  approvals: vi.fn(async () => []),
  budget: vi.fn(async () => null),
  employees: vi.fn(async (companyId: string) => [
    employee({ id: `emp-${companyId}`, companyId, name: `Person of ${companyId}` }),
  ]),
};
let bridge: ReturnType<typeof installBridge>;

beforeEach(() => {
  vi.clearAllMocks();
  create.mockResolvedValue({ ticketId: 'tick-1' });
  bridge = installBridge({
    companies: {
      list: async () => [
        company({ id: 'co-1', name: 'Northwind', settings }),
        company({ id: 'co-2', name: 'Contoso', settings }),
      ],
    },
    employees: { list: calls.employees },
    tickets: { list: async () => [], create },
    meetings: { list: calls.meetings },
    goals: { list: calls.goals },
    approvals: { list: calls.approvals },
    budgets: { getOverview: calls.budget },
  });
});

async function openTickets() {
  useAppStore.setState({ companyId: 'co-1', activeView: 'tickets' });
  renderApp(<App />);
  await screen.findByRole('heading', { name: 'Tickets', level: 1 });
}

describe('main-process events, on a view that shows none of them', () => {
  it.each([
    ['a meeting called from the palette', 'meeting.started', 'meetings'],
    ['a goal set by an employee', 'goal.created', 'goals'],
    ['someone hired by an employee', 'employee.hired', 'employees'],
    ['a budget that ran out', 'budget.exceeded', 'budget'],
    ['work that waits for approval', 'task.delegation_pending', 'approvals'],
  ] as const)('refreshes the shell after %s', async (_name, type, query) => {
    await openTickets();
    await waitFor(() => expect(calls[query]).toHaveBeenCalled());
    const before = calls[query].mock.calls.length;
    bridge.emit({ type, companyId: 'co-1', payload: {} });
    await waitFor(() => expect(calls[query].mock.calls.length).toBeGreaterThan(before));
  });
});

describe('the workspace switcher', () => {
  it('is on the frame once', async () => {
    await openTickets();
    expect(document.querySelectorAll('[data-workspace-switcher-trigger]')).toHaveLength(1);
  });
});

describe('switching workspace', () => {
  const field = (name: string) => screen.findByRole('combobox', { name });

  it('drops a form that was started in the other one', async () => {
    await openTickets();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Create Ticket' }));
    await user.selectOptions(await field('Assignee'), 'emp-co-1');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    act(() => useAppStore.getState().setCompanyId('co-2'));
    await user.click(await screen.findByRole('button', { name: 'Create Ticket' }));
    await screen.findByRole('option', { name: /Person of co-2/ });
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Fix the login page');
    const submit = screen.getAllByRole('button', { name: 'Create Ticket' }).at(-1);
    await user.click(submit as HTMLElement);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: 'co-2', assigneeId: undefined }),
    );
  });

  it('leaves Settings where it was', async () => {
    useAppStore.setState({ companyId: 'co-1', activeView: 'settings' });
    renderApp(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Data' }));
    act(() => useAppStore.getState().setCompanyId('co-2'));
    await waitFor(() => expect(calls.employees).toHaveBeenCalledWith('co-2'));
    expect(screen.getByRole('heading', { name: 'Data', level: 1 })).toBeInTheDocument();
  });
});
