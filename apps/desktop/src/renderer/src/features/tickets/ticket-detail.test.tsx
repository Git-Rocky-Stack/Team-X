/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Ticket, UpdateTicketRequest, VaultFile } from '@team-x/shared-types';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { TicketDetailPanel } from './ticket-detail.js';

import { employee, installBridge, message, renderView, ticket } from '@/test/harness';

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
        openingMessageId: null,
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

it('shows all that a person wrote, but not the message that repeats the ticket', async () => {
  const said = { authorId: 'user', authorKind: 'user' as const };
  const content = '**Ticket: Fix the login page**\n\n(no description)';
  const messages = [
    message({ ...said, id: 'opening', content }),
    message({ ...said, id: 'comment', content: '**Ticket: 12** is the one I mean.' }),
  ];
  let openingMessageId: string | null = 'opening';
  installBridge({
    tickets: {
      get: async () => ({
        ...ticket(),
        assignee: null,
        participants: [],
        messages: openingMessageId ? messages : messages.slice(1),
        openingMessageId,
      }),
    },
  });
  const first = renderView(<TicketDetailPanel ticketId="tick-1" employees={[]} />);
  expect(await screen.findByText(/is the one I mean/)).toBeInTheDocument();
  expect(screen.queryByText(/no description\)/)).not.toBeInTheDocument();
  first.unmount();

  // Written on a ticket that nobody was given yet, it is the first message there.
  openingMessageId = null;
  renderView(<TicketDetailPanel ticketId="tick-1" employees={[]} />);
  expect(await screen.findByText(/is the one I mean/)).toBeInTheDocument();
});

it('changes the priority of a ticket after it was filed', async () => {
  let priority: Ticket['priority'] = 'medium';
  const update = vi.fn(async (req: UpdateTicketRequest) => {
    priority = req.priority as Ticket['priority'];
  });
  installBridge({
    tickets: {
      get: async () => ({
        ...ticket({ priority }),
        assignee: null,
        participants: [],
        messages: [],
        openingMessageId: null,
      }),
      update,
    },
  });
  renderView(<TicketDetailPanel ticketId="tick-1" employees={[]} />);

  const select = await screen.findByLabelText('Priority');
  expect(select).toHaveDisplayValue('Medium');
  await userEvent.selectOptions(select, 'Critical');
  expect(update).toHaveBeenCalledExactlyOnceWith({ ticketId: 'tick-1', priority: 'critical' });
  expect(await screen.findByText(/Critical priority/)).toBeInTheDocument();
  expect(screen.getByLabelText('Priority')).toHaveDisplayValue('Critical');
});

it('says on the ticket who gets the attached files', async () => {
  installBridge({
    tickets: {
      get: async () => ({
        ...ticket(),
        assignee: null,
        participants: [],
        messages: [],
        openingMessageId: null,
      }),
      listAttachments: async () => [],
    },
    vault: { list: async () => [{ id: 'file-1', originalName: 'brief.md' } as VaultFile] },
  });
  renderView(<TicketDetailPanel ticketId="tick-1" employees={[]} />);

  const picker = await screen.findByLabelText('Attach a vault file');
  expect(picker).toHaveAccessibleDescription(
    'The next time an employee works on this ticket, their provider or runtime gets these names and the text of the last four text files, long ones in part.',
  );
});
