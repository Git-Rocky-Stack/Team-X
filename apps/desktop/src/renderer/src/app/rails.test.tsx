/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidenav } from './sidenav';
import { TeamRail } from './team-rail';

import { useAppStore } from '@/store/app-store';
import { company, employee, installBridge, renderView, ticket } from '@/test/harness';

beforeEach(() => {
  installBridge({ companies: { list: async () => [company()] } });
  useAppStore.setState({ companyId: 'co-1' });
});

describe('Sidenav', () => {
  it('names every destination and marks the open one', async () => {
    renderView(<Sidenav employees={[]} />);
    const nav = screen.getByRole('navigation', { name: 'Views' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((row) => row.textContent),
    ).toEqual([
      'Dashboard',
      'Autonomy',
      'Org',
      'Projects',
      'Tickets',
      'Meetings',
      'Chat',
      'Files',
      'Telemetry',
      'Audit',
      'Models',
      'Settings',
      'User Guide',
    ]);

    await userEvent.click(within(nav).getByRole('button', { name: 'Tickets' }));
    expect(useAppStore.getState().activeView).toBe('tickets');
    expect(within(nav).getByRole('button', { name: 'Tickets' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('says how much setup is left', async () => {
    renderView(<Sidenav employees={[]} />);
    expect(await screen.findByText(/^Setup, \d+ left$/)).toBeInTheDocument();
  });
});

describe('TeamRail', () => {
  it('names each person the way the E2E specs select them, and toggles their chat', async () => {
    renderView(<TeamRail employees={[employee()]} onHireClick={vi.fn()} />);
    const row = screen.getByRole('button', {
      name: 'Ada Reyes, Chief Technology Officer. Idle. Click to open chat.',
    });
    await userEvent.click(row);
    expect(useAppStore.getState().selectedEmployeeId).toBe('emp-ada');
    expect(row).toHaveAccessibleName(/Click to close chat\.$/);
  });

  it('counts only this company, and lights a lamp only for people who are not idle', () => {
    const working = {
      status: 'thinking' as const,
      currentStream: '',
      lastThreadId: null,
      lastMessageId: null,
    };
    useAppStore.setState({ employeeLive: { 'emp-ada': working, 'emp-elsewhere': working } });
    renderView(
      <TeamRail
        employees={[employee(), employee({ id: 'emp-bo', name: 'Bo Lind' })]}
        onHireClick={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2');
    expect(document.querySelectorAll('aside .led')).toHaveLength(1);
    // The lamp takes its room from the title, never from the name.
    const [title] = screen.getAllByText('Chief Technology Officer');
    expect(title?.parentElement).toContainElement(document.querySelector('aside .led'));
    expect(title?.parentElement).not.toHaveTextContent('Ada Reyes');
  });

  it('shows whose last turn failed and who has a blocked ticket', async () => {
    installBridge({
      tickets: {
        list: async () => [
          ticket({ assigneeId: 'emp-bo', status: 'blocked' }),
          ticket({ id: 'ticket-2', assigneeId: 'emp-ada', status: 'blocked' }),
          ticket({ id: 'ticket-3', assigneeId: 'emp-cy', status: 'done' }),
        ],
      },
    });
    useAppStore.setState({ companyId: 'co-1' });
    renderView(
      <TeamRail
        employees={[
          employee({ status: 'error' }),
          employee({ id: 'emp-bo', name: 'Bo Lind' }),
          employee({ id: 'emp-cy', name: 'Cy Moe' }),
        ]}
        onHireClick={vi.fn()}
      />,
    );
    await screen.findByRole('button', { name: /^Bo Lind, .+\. Blocked\. Click/ });
    expect(screen.getByRole('button', { name: /^Ada Reyes, .+\. Error\. Click/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Cy Moe, .+\. Idle\. Click/ })).toBeVisible();
    expect(screen.getByText('Blocked')).toHaveAttribute('data-lamp', 'hold');
    expect(screen.getByText('Error')).toHaveAttribute('data-lamp', 'fault');
  });

  it('points an empty team at hiring', async () => {
    const onHireClick = vi.fn();
    renderView(<TeamRail employees={[]} onHireClick={onHireClick} />);
    expect(screen.getByText(/No employees yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hire' }));
    expect(onHireClick).toHaveBeenCalledOnce();
  });
});
