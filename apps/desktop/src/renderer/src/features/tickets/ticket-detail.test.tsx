/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Ticket, UpdateTicketRequest, VaultFile } from '@team-x/shared-types';
import { cleanup, screen, waitFor } from '@testing-library/react';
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

/** An open ticket whose priority is saved by `save`. */
async function openPriority(save: () => Promise<void> = async () => undefined) {
  let priority: Ticket['priority'] = 'medium';
  const update = vi.fn(async (req: UpdateTicketRequest) => {
    await save();
    priority = req.priority as Ticket['priority'];
  });
  installBridge({ tickets: { get: async () => detail({ priority }), update } });
  renderView(<TicketDetailPanel ticketId="tick-1" employees={[]} />);
  const select = await screen.findByLabelText('Priority');
  expect(select).toHaveDisplayValue('Medium');
  return { select, update };
}

const detail = (of: Partial<Ticket> = {}) => ({
  ...ticket(of),
  assignee: null,
  participants: [],
  messages: [],
  openingMessageId: null,
});

it('changes the priority of a ticket after it was filed', async () => {
  const { select, update } = await openPriority();
  await userEvent.selectOptions(select, 'Critical');
  expect(update).toHaveBeenCalledExactlyOnceWith({ ticketId: 'tick-1', priority: 'critical' });
  expect(await screen.findByText(/Critical priority/)).toBeInTheDocument();
  expect(screen.getByLabelText('Priority')).toHaveDisplayValue('Critical');
});

it('keeps the old priority and says why when the new one cannot be saved', async () => {
  const { select } = await openPriority(() => Promise.reject(new Error('The disk is full.')));
  await userEvent.selectOptions(select, 'Critical');
  expect(await screen.findByRole('alert')).toHaveTextContent('The disk is full.');
  expect(select).toHaveDisplayValue('Medium');
  expect(select).toBeEnabled();
});

it('takes no second priority while the first is being saved', async () => {
  let saved: () => void = () => undefined;
  const { select, update } = await openPriority(
    () =>
      new Promise((resolve) => {
        saved = resolve;
      }),
  );
  await userEvent.selectOptions(select, 'Critical');
  await waitFor(() => expect(select).toBeDisabled());
  await userEvent.selectOptions(select, 'Low');
  saved();
  await waitFor(() => expect(select).toBeEnabled());
  expect(update).toHaveBeenCalledOnce();
  await waitFor(() => expect(select).toHaveDisplayValue('Critical'));
});

const WHAT_IS_SENT =
  'The next time an employee works on this ticket, their provider or runtime gets these names and the text of the last four text files, as it was at the upload, long ones in part. Of a file that can hold passwords, such as .env, credentials.json or secrets.yaml, they get only the name.';

function openFiles(attached: string[], listVault: () => Promise<VaultFile[]>) {
  const attachments = attached.map((fileName) => ({ id: fileName, fileId: fileName, fileName }));
  installBridge({
    tickets: { get: async () => detail(), listAttachments: async () => attachments as never },
    vault: { list: listVault },
  });
  renderView(<TicketDetailPanel ticketId="tick-1" employees={[]} />);
}

it('says on the ticket who gets the attached files', async () => {
  openFiles([], async () => [{ id: 'file-1', originalName: 'brief.md' } as VaultFile]);
  const picker = await screen.findByLabelText('Attach a vault file');
  expect(picker).toHaveAccessibleDescription(WHAT_IS_SENT);
});

it.each([
  ['is still loading', () => new Promise<never>(() => undefined)],
  ['could not be loaded', () => Promise.reject(new Error('The vault does not answer.'))],
])('says so also while the list of vault files %s', async (_, listVault) => {
  openFiles(['brief.md'], listVault);
  expect(await screen.findByText('brief.md')).toBeInTheDocument();
  expect(screen.getByText(WHAT_IS_SENT)).toBeInTheDocument();
  expect(screen.queryByText(/The vault is empty/)).not.toBeInTheDocument();
});

it('says when the list of vault files could not be loaded, and when the vault is empty', async () => {
  openFiles([], () => Promise.reject(new Error('The vault does not answer.')));
  expect(await screen.findByText('The vault does not answer.')).toBeInTheDocument();
  cleanup();
  openFiles([], async () => []);
  expect(await screen.findByText(/The vault is empty/)).toBeInTheDocument();
  expect(screen.queryByText(WHAT_IS_SENT)).not.toBeInTheDocument();
});
