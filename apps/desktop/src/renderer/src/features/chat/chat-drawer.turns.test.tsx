/**
 * @vitest-environment jsdom
 *
 * The user's line with one employee, driven by the events the main process sends.
 */
import '@/components/console/test-setup';

import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatDrawer } from './chat-drawer.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, message, renderView, thread, ticket } from '@/test/harness';

const DM = 'thread-1';
const TICKET = 'thread-ticket';
const ada = employee();
const bo = employee({ id: 'emp-bo', name: 'Bo Lind' });

const send = vi.fn();
const stop = vi.fn();
const resolveThread = vi.fn();
let bridge: ReturnType<typeof installBridge>;

beforeEach(() => {
  send.mockReset().mockImplementation(async ({ threadId }) => ({ threadId, messageId: 'msg-2' }));
  stop.mockReset().mockResolvedValue({ stopped: true });
  resolveThread.mockReset().mockImplementation(async ({ employeeId }) => ({
    threadId: employeeId === 'emp-ada' ? DM : 'thread-bo',
  }));
  bridge = installBridge({
    chat: {
      send,
      stop,
      resolveThread,
      list: async () => [message()],
      listThreads: async () => [
        thread(),
        thread({ id: TICKET, kind: 'ticket', subject: 'Fix the login page' }),
      ],
    },
    tickets: { list: async () => [ticket({ threadId: TICKET })] },
  });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

const turn = (type: string, threadId: string, payload: object = {}, employeeId = 'emp-ada') =>
  bridge.emit({
    type: type as never,
    companyId: 'co-1',
    actorId: type === 'token.delta' ? employeeId : 'orchestrator',
    payload: { threadId, messageId: 'msg-9', employeeId, ...payload },
  });

const select = (employeeId: string) =>
  act(() => useAppStore.getState().setSelectedEmployee(employeeId));
const closeDrawer = () => act(() => useAppStore.getState().setChatOpen(false));

async function field(name = 'Ada Reyes') {
  await screen.findByText('The build is green.');
  return screen.getByRole('textbox', { name: `Message ${name}` });
}

async function openAda() {
  useAppStore.setState({ companyId: 'co-1' });
  useAppStore.getState().setSelectedEmployee('emp-ada');
  renderView(<ChatDrawer employees={[ada, bo]} />);
  return field();
}

const write = async (text: string, key: 'Send' | 'Queue', name?: string) => {
  await userEvent.type(await field(name), text);
  await userEvent.click(screen.getByRole('button', { name: key }));
};

const sent = () => send.mock.calls.map(([request]) => [request.threadId, request.content]);

describe('a reply that ends while its drawer is closed', () => {
  it('leaves the line free after Stop', async () => {
    await openAda();
    turn('work.started', DM);
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    closeDrawer();
    turn('work.failed', DM, { error: 'Run canceled by user' });
    select('emp-ada');
    await field();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('leaves the line free when the reply had not even started', async () => {
    await openAda();
    await write('Ship it', 'Send');
    closeDrawer();
    turn('work.started', DM);
    turn('work.completed', DM);
    select('emp-ada');
    await field();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('still delivers what was queued', async () => {
    await openAda();
    turn('work.started', DM);
    await write('One more thing', 'Queue');
    closeDrawer();
    turn('work.completed', DM);
    await waitFor(() => expect(sent()).toEqual([[DM, 'One more thing']]));
  });
});

describe('an employee who works on a ticket at the same time', () => {
  it('does not write that work into the direct line, or hold it up', async () => {
    await openAda();
    turn('work.started', TICKET);
    turn('token.delta', TICKET, { delta: 'Patching the form' });
    expect(screen.queryByText('Patching the form')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    await write('How is it going?', 'Send');
    expect(sent()).toEqual([[DM, 'How is it going?']]);
  });

  it('keeps the two replies apart', async () => {
    await openAda();
    turn('work.started', DM);
    turn('token.delta', DM, { delta: 'Nearly ' });
    turn('work.started', TICKET);
    turn('token.delta', TICKET, { delta: 'Patching the form' });
    turn('token.delta', DM, { delta: 'done.' });
    expect(screen.getByText('Nearly done.')).toBeInTheDocument();
    turn('work.completed', TICKET);
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('never sends a queued message to a ticket that is only being looked at', async () => {
    await openAda();
    turn('work.started', DM);
    await write('Between us', 'Queue');
    await userEvent.click(screen.getByRole('button', { name: 'Threads' }));
    await userEvent.click(await screen.findByRole('button', { name: /Fix the login page/ }));
    turn('work.completed', DM);
    await waitFor(() => expect(sent()).toEqual([[DM, 'Between us']]));
  });
});

describe('a message that could not be sent', () => {
  it('goes back to the head of the queue until the user retries', async () => {
    send.mockRejectedValueOnce(new Error('The database is locked.'));
    await openAda();
    turn('work.started', DM);
    await write('First', 'Queue');
    await write('Second', 'Queue');
    turn('work.completed', DM);
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
    expect(screen.getByText('2 messages not sent yet.')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(sent().at(-1)).toEqual([DM, 'First']));
    turn('work.started', DM);
    turn('work.completed', DM);
    await waitFor(() => expect(sent().at(-1)).toEqual([DM, 'Second']));
  });

  it('is not reported to someone else', async () => {
    send.mockRejectedValue(new Error('The database is locked.'));
    await openAda();
    await write('Ship it', 'Send');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    select('emp-bo');
    await field('Bo Lind');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('failures the drawer used to keep to itself', () => {
  it('says when the conversation could not be opened, and can try again', async () => {
    resolveThread.mockRejectedValueOnce(new Error('The database is locked.'));
    useAppStore.setState({ companyId: 'co-1' });
    useAppStore.getState().setSelectedEmployee('emp-ada');
    renderView(<ChatDrawer employees={[ada, bo]} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The database is locked.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('The build is green.')).toBeInTheDocument();
  });

  it('says when a reply could not be stopped, and lets the user try again', async () => {
    stop.mockRejectedValueOnce(new Error('The engine is busy.'));
    await openAda();
    turn('work.started', DM);
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The engine is busy.');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
  });
});

describe('a message that nobody will answer any more', () => {
  it('does not hold up the line once it was dropped', async () => {
    await openAda();
    await write('Ship it', 'Send');
    turn('work.failed', DM, { error: 'Not answered, because the workspace was archived.' });
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('can be given up with Stop although the main process has nothing to stop', async () => {
    stop.mockResolvedValue({ stopped: false });
    await openAda();
    await write('Ship it', 'Send');
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument();
  });
});

describe('a turn that has to wait', () => {
  it('passes on what it waits for until it starts', async () => {
    const reason = 'Northwind is paused. The reply starts when you resume it.';
    await openAda();
    await write('Ship it', 'Send');
    turn('work.queued', DM, { holdReason: 'person', message: reason });
    expect(screen.getByText(reason)).toBeInTheDocument();
    turn('work.started', DM);
    expect(screen.queryByText(reason)).toBeNull();
  });
});

describe('opening someone else while a message is on its way', () => {
  it('stays with them when the answer comes', async () => {
    let answer = (_: object): void => undefined;
    const sending = new Promise<object>((resolve) => {
      answer = resolve;
    });
    send.mockImplementation(() => sending);
    await openAda();
    await write('Ship it', 'Send');
    select('emp-bo');
    await field('Bo Lind');
    await act(async () => answer({ threadId: DM, messageId: 'msg-2' }));
    expect(useAppStore.getState().activeThreadId).toBe('thread-bo');
    expect(
      within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Message Bo Lind' }),
    ).toBeInTheDocument();
  });
});
