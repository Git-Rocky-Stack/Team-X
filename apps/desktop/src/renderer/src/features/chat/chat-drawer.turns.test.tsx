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
const getPending = vi.fn();
const list = vi.fn();
let bridge: ReturnType<typeof installBridge>;
/** What the main process has not started to answer, oldest first. */
let waiting: Array<{ threadId: string; messageId: string; heldBecause: string | null }>;
/** The threads in which it writes a reply. */
let replying: Set<string>;

const wait = (messageId: string, heldBecause: string | null = null, threadId = DM) =>
  waiting.push({ threadId, messageId, heldBecause });

beforeEach(() => {
  waiting = [];
  replying = new Set();
  send.mockReset().mockImplementation(async ({ threadId }) => {
    const messageId = `msg-${waiting.length + 2}`;
    wait(messageId, null, threadId);
    return { threadId, messageId };
  });
  stop.mockReset().mockImplementation(async ({ threadId }) => {
    const before = waiting.length;
    const isEnding = replying.has(threadId);
    if (!isEnding) waiting = waiting.filter((message) => message.threadId !== threadId);
    return { stopped: true, isEnding, before };
  });
  resolveThread.mockReset().mockImplementation(async ({ employeeId }) => ({
    threadId: employeeId === 'emp-ada' ? DM : 'thread-bo',
  }));
  list.mockReset().mockImplementation(async () => [message()]);
  getPending.mockReset().mockImplementation(async (threadId: string) => ({
    isReplying: replying.has(threadId),
    waiting: waiting.filter((message) => message.threadId === threadId),
  }));
  bridge = installBridge({
    chat: {
      send,
      stop,
      resolveThread,
      list,
      getPending,
      listThreads: async () => [
        thread(),
        thread({ id: TICKET, kind: 'ticket', subject: 'Fix the login page' }),
      ],
    },
    tickets: { list: async () => [ticket({ threadId: TICKET })] },
  });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

/** An event about a turn. One that starts or fails takes the oldest message out of the queue. */
const turn = (type: string, threadId: string, payload: object = {}, employeeId = 'emp-ada') => {
  if (type === 'work.started' || type === 'work.failed') {
    const next = waiting.find((message) => message.threadId === threadId);
    waiting = waiting.filter((message) => message !== next);
  }
  if (type === 'work.started') replying.add(threadId);
  const live = useAppStore.getState().turns[threadId];
  const offset = live ? live.from + live.text.length : 0;
  if (type === 'work.completed' || type === 'work.failed') replying.delete(threadId);
  bridge.emit({
    type: type as never,
    companyId: 'co-1',
    actorId: type === 'token.delta' ? employeeId : 'orchestrator',
    payload: { threadId, messageId: 'msg-9', employeeId, offset, ...payload },
  });
};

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

  it('has handed over what was queued long before, exactly once', async () => {
    await openAda();
    turn('work.started', DM);
    await write('One more thing', 'Queue');
    expect(sent()).toEqual([[DM, 'One more thing']]);
    expect(
      await screen.findByText('1 message queued until this reply finishes.'),
    ).toBeInTheDocument();
    closeDrawer();
    turn('work.completed', DM);
    select('emp-ada');
    await field();
    expect(sent()).toHaveLength(1);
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
    expect(sent()).toEqual([[DM, 'Between us']]);
  });
});

describe('a message that could not be sent', () => {
  it('stays in the field with the reason, also while a reply is being written', async () => {
    send.mockRejectedValueOnce(new Error('The database is locked.'));
    await openAda();
    turn('work.started', DM);
    await write('First', 'Queue');
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
    expect(await field()).toHaveValue('First');

    await userEvent.click(screen.getByRole('button', { name: 'Queue' }));
    await waitFor(async () => expect(await field()).toHaveValue(''));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sent()).toEqual([
      [DM, 'First'],
      [DM, 'First'],
    ]);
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
    await openAda();
    await write('Ship it', 'Send');
    await screen.findByRole('button', { name: 'Queue' });
    stop.mockImplementation(async () => {
      waiting = [];
      return { stopped: false, isEnding: false };
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument();
  });
});

describe('a turn that has to wait', () => {
  const reason = 'Northwind is paused. The reply starts when you resume it.';

  it('passes on what it waits for until it starts', async () => {
    await openAda();
    await write('Ship it', 'Send');
    waiting = waiting.map((message) => ({ ...message, heldBecause: reason }));
    turn('work.queued', DM, { holdReason: 'person', message: reason });
    expect(await screen.findByText(reason)).toBeInTheDocument();
    turn('work.started', DM);
    await waitFor(() => expect(screen.queryByText(reason)).toBeNull());
  });

  it('says so and can be stopped after a restart, when no event tells of it', async () => {
    wait('msg-from-yesterday', reason);
    await openAda();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stop).toHaveBeenCalledExactlyOnceWith({ threadId: DM });
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.queryByText(reason)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });
});

describe('a window that is reloaded while a reply is being written', () => {
  /** The reply has begun, and no event tells the new window of it. */
  const openLate = () => {
    replying.add(DM);
    return openAda();
  };

  it('can stop the reply before it says anything more', async () => {
    await openLate();
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(stop).toHaveBeenCalledExactlyOnceWith({ threadId: DM });
    // It ends when the main process says so, and that is no failure to report.
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    turn('work.failed', DM, { error: 'Run canceled by user' });
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.queryByText(/Run canceled by user/)).toBeNull();
  });

  it('is free once the reply has ended', async () => {
    await openLate();
    await screen.findByRole('button', { name: 'Stop' });
    turn('work.completed', DM);
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  describe('and has said something already', () => {
    let saved: string;
    beforeEach(() => {
      saved = 'The first half, ';
      list.mockImplementation(async () => [
        message(),
        message({ id: 'msg-9', authorId: 'emp-ada', authorKind: 'employee', content: saved }),
      ]);
    });
    const shown = () => screen.getAllByText(/half/).map(({ textContent }) => textContent);

    it('goes on from what is saved, without losing or repeating any of it', async () => {
      await openLate();
      expect(await screen.findByText('The first half,')).toBeInTheDocument();
      turn('token.delta', DM, { offset: saved.length, delta: 'the second' });
      expect(shown()).toEqual(['The first half, the second']);
      // Saved meanwhile, it holds words that have streamed in as well.
      saved += 'the second half';
      turn('token.delta', DM, { delta: ' half.' });
      bridge.emit({
        type: 'message.persisted',
        companyId: 'co-1',
        payload: { threadId: DM, messageId: 'msg-9' },
      });
      await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(1));
      expect(shown()).toEqual(['The first half, the second half.']);
    });

    it('waits for words that are not saved yet, instead of leaving them out', async () => {
      await openLate();
      expect(await screen.findByText('The first half,')).toBeInTheDocument();
      turn('token.delta', DM, { offset: 'The first half, the second'.length, delta: ' half.' });
      expect(shown()).toEqual(['The first half, ']);
      saved = 'The first half, the second half.';
      await waitFor(() => expect(shown()).toEqual(['The first half, the second half.']));
    });
  });

  it('counts what is queued behind the reply', async () => {
    wait('msg-2');
    await openLate();
    expect(
      await screen.findByText('1 message queued until this reply finishes.'),
    ).toBeInTheDocument();
  });
});

describe('a line that changes without a word about its turn', () => {
  const reason = 'This workspace is paused. Ada Reyes answers when you resume it.';

  it.each([
    ['ticket.closed', {}],
    ['employee.fired', {}],
    ['schedule.completed', {}],
    ['schedule.deleted', {}],
    ['schedule.updated', {}],
    ['proactive.enabled_changed', {}],
    // The conversation of the ticket is another one than this.
    ['ticket.updated', { threadId: TICKET }],
    ['ticket.assigned', { threadId: TICKET }],
    ['ticket.participantRemoved', { threadId: TICKET }],
    // The note about what was called off.
    ['message.persisted', { threadId: DM, messageId: 'note-1' }],
  ])('is free after %s ended what waited', async (type, payload) => {
    wait('msg-2', reason);
    await openAda();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    waiting = [];
    bridge.emit({ type: type as never, companyId: 'co-1', payload });
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.queryByText(reason)).toBeNull();
  });

  it('can be stopped as soon as it waits for work that was planned again', async () => {
    await openAda();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    wait('msg-2', reason);
    bridge.emit({ type: 'schedule.updated', companyId: 'co-1' });
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('no longer says that the workspace is paused once it is not', async () => {
    wait('msg-2', reason);
    await openAda();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    waiting = waiting.map((message) => ({ ...message, heldBecause: null }));
    bridge.emit({ type: 'company.resumed', companyId: 'co-1' });
    await waitFor(() => expect(screen.queryByText(reason)).toBeNull());
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });
});

describe('Stop while something else is on its way', () => {
  /** Holds the next call of `mock` until the test lets it go on. */
  function hold(mock: typeof send) {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const go = mock.getMockImplementation();
    mock.mockImplementationOnce(async (...args) => {
      await gate;
      return go?.(...args);
    });
    return () => act(async () => release());
  }

  it('ends with the message that was given up, not with the reply after it', async () => {
    wait('msg-2');
    wait('msg-3');
    await openAda();
    // The first one had no run yet, so no event tells of its end, and the next one starts.
    stop.mockImplementation(async () => {
      waiting = waiting.slice(1);
      queueMicrotask(() => setTimeout(() => turn('work.started', DM, { messageId: 'msg-10' })));
      return { stopped: true, isEnding: false };
    });
    const release = hold(getPending);
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(useAppStore.getState().turns[DM]).toBeDefined());
    await release();

    expect(await screen.findByRole('button', { name: 'Stop' })).toBeEnabled();
    turn('work.failed', DM, { error: 'Provider error 500' });
    expect(await screen.findByText(/Provider error 500/)).toBeInTheDocument();
  });

  it('still clears the field once the message is stored', async () => {
    await openAda();
    turn('work.started', DM);
    const release = hold(send);
    await write('First', 'Queue');
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await release();
    await waitFor(async () => expect(await field()).toHaveValue(''));
  });

  it('still says why the message could not be sent', async () => {
    await openAda();
    turn('work.started', DM);
    const release = hold(send.mockRejectedValue(new Error('The database is locked.')));
    await write('First', 'Queue');
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await release();
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
    expect(await field()).toHaveValue('First');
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
