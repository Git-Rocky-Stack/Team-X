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
let bridge: ReturnType<typeof installBridge>;

const thinking = {
  status: 'thinking' as const,
  currentStream: '',
  lastThreadId: 'thread-1',
  lastMessageId: null,
};

beforeEach(() => {
  send.mockReset().mockResolvedValue({ threadId: 'thread-1', messageId: 'msg-2' });
  stop.mockReset().mockResolvedValue({ stopped: true });
  listMessages.mockReset().mockResolvedValue([message()]);
  listThreads.mockReset().mockResolvedValue([thread()]);
  bridge = installBridge({
    chat: {
      send,
      stop,
      list: listMessages,
      listThreads,
      resolveThread: async () => ({ threadId: 'thread-1' }),
    },
    tickets: { list: async () => [ticket({ threadId: 'thread-ticket' })] },
  });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

/** Opens Ada's direct line. */
async function openDirect() {
  useAppStore.setState({ companyId: 'co-1' });
  useAppStore.getState().setSelectedEmployee('emp-ada');
  renderView(<ChatDrawer employees={[employee()]} />);
  await screen.findByText('The build is green.');
  return screen.getByRole('textbox', { name: 'Message Ada Reyes' });
}

describe('direct chat queue', () => {
  it('keeps queued follow-up messages in FIFO order per direct-chat employee', () => {
    const store = useAppStore.getState() as {
      pendingDirectChats?: Record<string, { queuedMessages: string[] }>;
      enqueueQueuedDirectChatMessage?: (employeeId: string, content: string) => void;
      dequeueQueuedDirectChatMessage?: (employeeId: string) => string | null;
    };

    expect(typeof store.enqueueQueuedDirectChatMessage).toBe('function');
    expect(typeof store.dequeueQueuedDirectChatMessage).toBe('function');

    store.enqueueQueuedDirectChatMessage?.('emp-1', 'first follow-up');
    store.enqueueQueuedDirectChatMessage?.('emp-1', 'second follow-up');

    expect(useAppStore.getState().pendingDirectChats?.['emp-1']?.queuedMessages).toEqual([
      'first follow-up',
      'second follow-up',
    ]);
    expect(store.dequeueQueuedDirectChatMessage?.('emp-1')).toBe('first follow-up');
    expect(store.dequeueQueuedDirectChatMessage?.('emp-1')).toBe('second follow-up');
    expect(store.dequeueQueuedDirectChatMessage?.('emp-1')).toBeNull();
  });

  it('tracks stop and awaiting-reply flags separately from the queued messages', () => {
    const store = useAppStore.getState() as {
      pendingDirectChats?: Record<
        string,
        { queuedMessages: string[]; isStopping: boolean; awaitingReply: boolean }
      >;
      setDirectChatStopping?: (employeeId: string, isStopping: boolean) => void;
      setDirectChatAwaitingReply?: (employeeId: string, awaitingReply: boolean) => void;
    };

    expect(typeof store.setDirectChatStopping).toBe('function');
    expect(typeof store.setDirectChatAwaitingReply).toBe('function');

    store.setDirectChatStopping?.('emp-1', true);
    store.setDirectChatAwaitingReply?.('emp-1', true);

    expect(useAppStore.getState().pendingDirectChats?.['emp-1']).toMatchObject({
      queuedMessages: [],
      isStopping: true,
      awaitingReply: true,
    });
  });
});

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

  it('stays writable while a reply is on its way, and queues what you send', async () => {
    const field = await openDirect();
    act(() => useAppStore.setState({ employeeLive: { 'emp-ada': thinking } }));
    await userEvent.type(field, 'One more thing');
    await userEvent.click(screen.getByRole('button', { name: 'Queue' }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText('1 message queued until this reply finishes.')).toBeInTheDocument();

    act(() =>
      useAppStore.setState({ employeeLive: { 'emp-ada': { ...thinking, status: 'idle' } } }),
    );
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ content: 'One more thing' })),
    );
  });

  it('can stop a reply', async () => {
    await openDirect();
    act(() => useAppStore.setState({ employeeLive: { 'emp-ada': thinking } }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stop).toHaveBeenCalledExactlyOnceWith({ threadId: 'thread-1' });
  });

  it('stays on the direct line when the employee works in another thread', async () => {
    await openDirect();
    act(() =>
      useAppStore.setState({
        employeeLive: { 'emp-ada': { ...thinking, lastThreadId: 'thread-ticket' } },
      }),
    );
    expect(listMessages).not.toHaveBeenCalledWith('thread-ticket');
  });

  it('shows why a refused turn has no reply, and stops waiting for one', async () => {
    await openDirect();
    act(() => {
      useAppStore.getState().setDirectChatAwaitingReply('emp-ada', true);
      useAppStore.setState({
        employeeLive: {
          'emp-ada': {
            ...thinking,
            status: 'idle',
            lastFailure: { threadId: 'thread-1', error: 'Local only is set.', at: 1 },
          },
        },
      });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ada Reyes could not reply. Local only is set.',
    );
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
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
