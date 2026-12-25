/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { TicketDetailPanel } from './ticket-detail.js';

import { employee, installBridge, renderView, ticket } from '@/test/harness';

it('names the former employee who finished a ticket, and can hand it to someone else', async () => {
  const ada = employee();
  const iris = employee({ id: 'emp-iris', name: 'Iris Kova', status: 'fired' });
  const assign = vi.fn().mockResolvedValue(undefined);
  installBridge({
    tickets: {
      get: async () => ({
        ...ticket({ status: 'done', assigneeId: 'emp-iris' }),
        participants: [],
        messages: [],
      }),
      assign,
    },
    employees: { list: async () => [ada, iris] },
  });
  renderView(<TicketDetailPanel ticketId="tick-1" employees={[ada]} />);

  const select = await screen.findByLabelText('Assignee');
  await waitFor(() => expect(select).toHaveDisplayValue('Iris Kova, former employee'));
  await userEvent.selectOptions(select, 'emp-ada');
  expect(assign).toHaveBeenCalledWith(
    expect.objectContaining({ ticketId: 'tick-1', assigneeId: 'emp-ada' }),
  );
});
