/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TicketsView, describeTickets } from './tickets-view.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, renderView, ticket } from '@/test/harness';

const update = vi.fn();

function setup(list: () => Promise<unknown>, companyId: string | null = 'co-1') {
  installBridge({ tickets: { list, update } });
  const { container } = renderView(<TicketsView companyId={companyId} employees={[employee()]} />);
  return () =>
    container.querySelector('[data-tickets-view]')?.getAttribute('data-tickets-view-state');
}

describe('TicketsView', () => {
  it('asks for a workspace, and says when it is loading or empty', async () => {
    expect(setup(vi.fn(), null)()).toBe('no-company');
    const state = setup(async () => []);
    expect(state()).toBe('loading');
    expect(await screen.findByText('No tickets yet')).toBeInTheDocument();
    // The one lit key is the header's, so the empty board does not repeat it.
    expect(screen.getAllByRole('button', { name: 'Create Ticket' })).toHaveLength(2);
    expect(state()).toBe('empty');
  });

  it('can retry a failed load', async () => {
    const list = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue([ticket()]);
    setup(list);
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Fix the login page')).toBeInTheDocument();
  });

  it('files each ticket under its status and opens one over the board', async () => {
    setup(async () => [
      ticket(),
      ticket({ id: 'tick-2', title: 'Ship the beta', status: 'in-progress', assigneeId: null }),
    ]);
    const lane = await screen.findByRole('region', { name: 'In progress' });
    const card = within(lane).getByRole('button', { name: /Ship the beta/ });
    expect(card).toHaveTextContent('Unassigned');
    await userEvent.click(card);
    expect(useAppStore.getState().activeTicketId).toBe('tick-2');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('dragging a ticket', () => {
  const dropOnDone = async () => {
    setup(async () => [ticket()]);
    const lane = await screen.findByRole('region', { name: 'Done' });
    fireEvent.drop(lane, { dataTransfer: { getData: () => 'tick-1' } });
  };

  it('changes its status', async () => {
    update.mockResolvedValue(undefined);
    await dropOnDone();
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: 'done' })),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says why it went back', async () => {
    update.mockRejectedValue(new Error('The database is locked.'));
    await dropOnDone();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The ticket was not moved. The database is locked.');
    await userEvent.click(screen.getByRole('button', { name: 'Close message' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('describeTickets', () => {
  it('leads with what needs a person, and stays quiet otherwise', () => {
    expect(describeTickets([ticket()])).toBe('1 ticket to finish.');
    expect(
      describeTickets([
        ticket({ status: 'blocked', assigneeId: null }),
        ticket({ priority: 'critical' }),
        ticket({ status: 'done', priority: 'critical', assigneeId: null }),
      ]),
    ).toBe('2 tickets to finish, 1 blocked, 1 critical, 1 unassigned.');
  });
});
