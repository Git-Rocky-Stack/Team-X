/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatDrawer } from './chat-drawer.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, message, renderView, thread, ticket } from '@/test/harness';

const send = vi.fn();
const stop = vi.fn();
const listMessages = vi.fn();
const listThreads = vi.fn();
const listTickets = vi.fn();
let bridge: ReturnType<typeof installBridge>;

beforeEach(() => {
  send.mockReset().mockResolvedValue({ threadId: 'thread-1', messageId: 'msg-2' });
  stop.mockReset().mockResolvedValue({ stopped: true });
  listMessages.mockReset().mockResolvedValue([message()]);
  listThreads.mockReset().mockResolvedValue([thread()]);
  listTickets.mockReset().mockResolvedValue([ticket({ threadId: 'thread-ticket' })]);
  bridge = installBridge({
    chat: {
      send,
      stop,
      getPending: async () => ({ isReplying: false, waiting: [] }),
      list: listMessages,
      listThreads,
      resolveThread: async () => ({ threadId: 'thread-1' }),
    },
    tickets: { list: listTickets },
  });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

/** What the main process sends about a turn of Ada's. */
const turn = (type: 'work.started' | 'work.completed' | 'work.failed', payload: object = {}) =>
  bridge.emit({
    type,
    companyId: 'co-1',
    payload: { threadId: 'thread-1', employeeId: 'emp-ada', ...payload },
  });

/** Opens Ada's direct line. */
async function openDirect() {
  useAppStore.setState({ companyId: 'co-1' });
  useAppStore.getState().setSelectedEmployee('emp-ada');
  renderView(<ChatDrawer employees={[employee()]} />);
  await screen.findByText('The build is green.');
  return screen.getByRole('textbox', { name: 'Message Ada Reyes' });
}

describe('direct chat', () => {
  it('sends to the resolved thread and clears the field once it is sent', async () => {
    const field = await openDirect();
    await userEvent.type(field, 'Ship it{Control>}{Enter}{/Control}');
    expect(send).toHaveBeenCalledExactlyOnceWith({
      threadId: 'thread-1',
      employeeId: 'emp-ada',
      content: 'Ship it',
    });
    await waitFor(() => expect(field).toHaveValue(''));
  });

  it('says what the employee is doing now, as the team list does', async () => {
    listTickets.mockResolvedValue([ticket({ status: 'blocked' })]);
    await openDirect();
    expect(await screen.findByText('Blocked')).toBeVisible();
  });

  it('adds the conversation it starts to the lists', async () => {
    listThreads.mockResolvedValueOnce([]);
    useAppStore.setState({ companyId: 'co-1' });
    renderView(<ChatDrawer employees={[employee()]} />);
    await waitFor(() => expect(listThreads).toHaveResolvedTimes(1));

    act(() => useAppStore.getState().setSelectedEmployee('emp-ada'));

    await waitFor(() => expect(listThreads).toHaveBeenCalledTimes(2));
  });

  it('keeps the text and says why when a message could not be sent', async () => {
    send.mockRejectedValue(new Error('The database is locked.'));
    const field = await openDirect();
    await userEvent.type(field, 'Ship it{Control>}{Enter}{/Control}');
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
    expect(field).toHaveValue('Ship it');
  });

  it('stays writable while a reply is on its way, and hands over what you send', async () => {
    const field = await openDirect();
    turn('work.started');
    await userEvent.type(field, 'One more thing');
    await userEvent.click(screen.getByRole('button', { name: 'Queue' }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ content: 'One more thing' }));
    await waitFor(() => expect(field).toHaveValue(''));
  });

  it('shows what waits below the reply that is being written', async () => {
    listMessages.mockResolvedValue([
      message({ id: 'msg-1', authorKind: 'user', content: 'Ship it' }),
      message({ id: 'msg-reply', content: 'Ship' }),
      message({ id: 'msg-2', authorKind: 'user', content: 'And tell Bo' }),
      message({ id: 'msg-0', content: 'The build is green.' }),
    ]);
    await openDirect();
    turn('work.started');
    bridge.emit({
      type: 'token.delta',
      companyId: 'co-1',
      actorId: 'emp-ada',
      payload: { threadId: 'thread-1', messageId: 'msg-reply', offset: 0, delta: 'Shipping now' },
    });
    const text = screen.getByRole('dialog').textContent ?? '';
    const order = ['Ship it', 'Shipping now', 'And tell Bo'].map((part) => text.indexOf(part));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
  });

  it('can stop a reply', async () => {
    await openDirect();
    turn('work.started');
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stop).toHaveBeenCalledExactlyOnceWith({ threadId: 'thread-1' });
  });

  it('stays on the direct line when the employee works in another thread', async () => {
    await openDirect();
    turn('work.started', { threadId: 'thread-ticket' });
    expect(listMessages).not.toHaveBeenCalledWith('thread-ticket');
  });

  it('shows why a refused turn has no reply, and stops waiting for one', async () => {
    const field = await openDirect();
    await userEvent.type(field, 'Ship it{Control>}{Enter}{/Control}');
    turn('work.failed', { error: 'Local only is set.' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ada Reyes could not reply. Local only is set.',
    );
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('says beside the name that the last turn failed', async () => {
    useAppStore.setState({
      companyId: 'co-1',
      // What a turn that has ended leaves behind.
      employeeLive: {
        'emp-ada': { status: 'idle', currentStream: '', lastThreadId: null, lastMessageId: null },
      },
    });
    useAppStore.getState().setSelectedEmployee('emp-ada');
    renderView(<ChatDrawer employees={[employee({ status: 'error' })]} />);
    expect(await screen.findByText('Error')).toHaveAttribute('data-lamp', 'fault');
  });
});

describe('thread index', () => {
  const ticketThread = thread({
    id: 'thread-ticket',
    kind: 'ticket',
    subject: 'Fix the login page',
  });

  function openIndex() {
    useAppStore.setState({ companyId: 'co-1' });
    useAppStore.getState().openThreadList();
    renderView(<ChatDrawer employees={[employee()]} />);
  }

  it('groups conversations by who is talking', async () => {
    listThreads.mockResolvedValue([thread(), ticketThread]);
    openIndex();
    expect(await screen.findByRole('heading', { name: 'With you' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tickets' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Meetings' })).toBeNull();
  });

  it('previews a ticket beside the index instead of leaving it', async () => {
    listThreads.mockResolvedValue([ticketThread]);
    openIndex();
    await userEvent.click(await screen.findByRole('button', { name: /Fix the login page/ }));
    const preview = document.querySelector<HTMLElement>('[data-thread-ticket-preview]');
    expect(preview).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Threads' })).toBeInTheDocument();
    await userEvent.click(
      within(preview as HTMLElement).getByRole('button', { name: 'Close detail' }),
    );
    expect(document.querySelector('[data-thread-ticket-preview]')).toBeNull();
  });

  it('refreshes when a Copilot run ends', async () => {
    openIndex();
    await screen.findByRole('heading', { name: 'With you' });
    listThreads.mockResolvedValue([
      thread({ id: 'thread-copilot', subject: 'Plan the week', isSystemAgent: true }),
    ]);
    bridge.emit({ type: 'agentic.completed', companyId: 'co-1' });
    expect(await screen.findByRole('heading', { name: 'Copilot' })).toBeInTheDocument();
  });
});
