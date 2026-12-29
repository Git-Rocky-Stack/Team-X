/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { IpcCommandHistoryEntry, IpcParseResult } from '@team-x/shared-types';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CommandPalette } from './command-palette.js';

import { useAppStore } from '@/store/app-store.js';

const command = {
  parse: vi.fn(),
  execute: vi.fn(),
  history: vi.fn(),
  stop: vi.fn(),
  getRunSnapshot: vi.fn(),
};
const closeTicket = vi.fn();
const onOpenChange = vi.fn();

function entry(id: string, text: string): IpcCommandHistoryEntry {
  return {
    id,
    text,
    intent: 'check_status',
    entities: {},
    executedAt: new Date().toISOString(),
    outcome: 'ok',
    companyId: 'co-1',
    actorId: 'user',
  };
}

function ready(
  intent: 'create_ticket' | 'show_view' | 'complex_request',
  entities: Record<string, string>,
) {
  return { kind: 'ready', intent, entities, summary: 'Ready to go' } satisfies IpcParseResult;
}

function renderPalette() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <CommandPalette open onOpenChange={onOpenChange} companyId="co-1" />
    </QueryClientProvider>,
  );
  return screen.getByRole('textbox', { name: 'Command input' });
}

const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
/** Enter, pressed at this moment. */
const press = (input: HTMLElement) => fireEvent.keyDown(input, { key: 'Enter' });
const realNow = performance.now.bind(performance);
let later = 0;
/** Enter, pressed by someone who has had the time to see what is there. */
function enter(input: HTMLElement) {
  later += 400;
  return press(input);
}
/** Lets a request that should not be there leave, before a test says that none did. */
const pause = (ms = 20) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
/** Types a command and asks for its reading. */
function ask(input: HTMLElement, value: string) {
  type(input, value);
  enter(input);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(performance, 'now').mockImplementation(() => realNow() + later);
  command.history.mockResolvedValue([]);
  closeTicket.mockResolvedValue(undefined);
  (window as unknown as { teamx: unknown }).teamx = {
    command,
    tickets: { close: closeTicket },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
  useAppStore.setState({ activeView: 'dashboard' });
});

describe('CommandPalette', () => {
  it('never runs a reading of older text', async () => {
    command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
    const input = renderPalette();
    ask(input, 'file a ticket for login');
    await screen.findByText('Press Enter to run');

    ask(input, 'file a ticket for login errors');

    expect(command.execute).not.toHaveBeenCalled();
    await waitFor(() => expect(command.parse).toHaveBeenCalledTimes(2));
  });

  it('leaves the focus in the input when a command needs confirming', async () => {
    command.parse.mockResolvedValue({
      kind: 'needs_confirmation',
      intent: 'fire_employee',
      entities: { employeeId: 'e-1' },
      summary: 'Fire employee e-1?',
      gateKind: 'destructive',
      pending: { intent: 'fire_employee', entities: {}, rawText: 'fire Ada', classifiedAt: '' },
    } satisfies IpcParseResult);
    command.execute.mockResolvedValue({ kind: 'ok', intent: 'fire_employee', summary: 'Fired' });
    const input = renderPalette();
    input.focus();
    ask(input, 'fire Ada');
    const confirm = await screen.findByRole('button', { name: 'Confirm' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(input).toHaveFocus();

    enter(input);
    expect(confirm).toHaveFocus();
    expect(command.execute).not.toHaveBeenCalled();

    fireEvent.click(confirm);
    await waitFor(() =>
      expect(command.execute).toHaveBeenCalledWith(
        expect.objectContaining({ intent: 'fire_employee', confirmed: true }),
      ),
    );
  });

  it('opens the view a typed command asks for', async () => {
    command.parse.mockResolvedValue(ready('show_view', { view: 'org chart' }));
    command.execute.mockResolvedValue({ kind: 'ok', intent: 'show_view', summary: 'Navigate' });
    const input = renderPalette();
    ask(input, 'show me the org chart');
    await screen.findByText('Press Enter to run');
    enter(input);

    await waitFor(() => expect(useAppStore.getState().activeView).toBe('org'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('opens a view from a slash command without asking the classifier', () => {
    const input = renderPalette();
    type(input, '/show user-guide');
    enter(input);
    expect(useAppStore.getState().activeView).toBe('user-guide');
    expect(command.parse).not.toHaveBeenCalled();
  });

  it('undoes a filed ticket by closing it, and says so', async () => {
    command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
    command.execute.mockResolvedValue({
      kind: 'ok',
      intent: 'create_ticket',
      resultId: 't-7',
      summary: 'Filed ticket login',
    });
    const input = renderPalette();
    ask(input, 'file a ticket for login');
    await screen.findByText('Press Enter to run');
    enter(input);

    // The open dialog hides the notice behind it from the accessibility tree.
    fireEvent.click(await screen.findByRole('button', { name: 'Undo', hidden: true }));
    expect(closeTicket).toHaveBeenCalledWith('t-7');
    expect(await screen.findByText('Undone. The new ticket is closed.')).toBeInTheDocument();
  });

  it('shows why a command did not run', async () => {
    command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
    command.execute.mockResolvedValue({
      kind: 'error',
      code: 'handler_error',
      message: 'The database is locked.',
    });
    const input = renderPalette();
    ask(input, 'file a ticket for login');
    await screen.findByText('Press Enter to run');
    enter(input);
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
  });

  describe('Enter reads, and Enter again runs', () => {
    const LOGIN = 'file a ticket for login';
    const UNREAD = 'Press Enter to have it read. The text goes to your model provider.';

    /** A reading that arrives when the test says so. */
    function slowReading() {
      let arrive: (result: IpcParseResult) => void = () => undefined;
      command.parse.mockReturnValueOnce(
        new Promise<IpcParseResult>((resolve) => {
          arrive = resolve;
        }),
      );
      return (result: IpcParseResult) => act(async () => arrive(result));
    }

    it('sends nothing while someone types, however long they pause', async () => {
      const input = renderPalette();
      type(input, 'file a ticket');
      await pause(400);
      type(input, LOGIN);
      await pause(400);

      expect(command.parse).not.toHaveBeenCalled();
      expect(screen.getByText(UNREAD)).toBeInTheDocument();
    });

    it('sends the command once on Enter, and runs it on the next', async () => {
      command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
      command.execute.mockResolvedValue({ kind: 'ok', intent: 'create_ticket', summary: 'Filed' });
      const input = renderPalette();
      ask(input, `  ${LOGIN} `);
      await screen.findByText('Press Enter to run');
      expect(command.parse).toHaveBeenCalledTimes(1);
      expect(command.parse).toHaveBeenCalledWith(
        expect.objectContaining({ text: LOGIN, companyId: 'co-1', currentView: 'dashboard' }),
      );
      expect(command.execute).not.toHaveBeenCalled();

      enter(input);
      await waitFor(() => expect(command.execute).toHaveBeenCalledTimes(1));
      expect(command.parse).toHaveBeenCalledTimes(1);
    });

    it('does nothing on a second Enter that is faster than the reading', async () => {
      const arrive = slowReading();
      const input = renderPalette();
      ask(input, LOGIN);
      enter(input);
      enter(input);
      expect(screen.getByText('Reading')).toBeInTheDocument();

      await arrive(ready('create_ticket', { title: 'login' }));
      expect(screen.getByText('Press Enter to run')).toBeInTheDocument();
      expect(command.parse).toHaveBeenCalledTimes(1);
      expect(command.execute).not.toHaveBeenCalled();
    });

    it('takes no Enter for a reading that has only just appeared', async () => {
      command.execute.mockResolvedValue({ kind: 'ok', intent: 'create_ticket', summary: 'Filed' });
      const arrive = slowReading();
      const input = renderPalette();
      ask(input, LOGIN);
      await arrive(ready('create_ticket', { title: 'login' }));
      press(input);
      later += 300;
      press(input);
      await pause();
      expect(screen.getByText('Press Enter to run')).toBeInTheDocument();
      expect(command.execute).not.toHaveBeenCalled();

      later += 100;
      press(input);
      await waitFor(() => expect(command.execute).toHaveBeenCalledTimes(1));
    });

    it('takes no Enter for an error that has only just appeared', async () => {
      command.parse.mockRejectedValue(new Error('The connection was lost.'));
      const input = renderPalette();
      ask(input, LOGIN);
      await screen.findByRole('alert');
      press(input);
      await pause();
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(command.parse).toHaveBeenCalledTimes(1);
    });

    it('takes no Enter for a choice that has only just appeared', async () => {
      command.parse.mockResolvedValue({
        kind: 'needs_clarification',
        missing: 'assigneeId',
        prompt: 'Which one?',
        options: ['Mike Ross', 'Mike Reyes'],
        optionIds: ['e-1', 'e-2'],
        ambiguousWords: 'Mike',
        pending: { intent: 'create_ticket', entities: {}, rawText: 'for Mike', classifiedAt: '' },
      });
      const input = renderPalette();
      ask(input, 'for Mike');
      await screen.findByText('Which one?');
      press(input);
      await pause();
      expect(screen.getByRole('button', { name: 'Mike Ross' })).toBeInTheDocument();
      expect(command.parse).toHaveBeenCalledTimes(1);

      enter(input);
      await waitFor(() => expect(command.parse).toHaveBeenCalledTimes(2));
    });

    it('takes no Enter for a question that has only just appeared', async () => {
      const question = { intent: 'complex_request', summary: 'Start it?' } as const;
      command.parse.mockResolvedValue(ready('complex_request', {}));
      command.execute.mockResolvedValue({
        kind: 'needs_confirmation',
        gateKind: 'write-side',
        ...question,
      });
      const input = renderPalette();
      ask(input, 'break down Atlas');
      await screen.findByText('Press Enter to run');
      enter(input);
      const confirm = await screen.findByRole('button', { name: 'Confirm' });
      press(input);
      expect(confirm).not.toHaveFocus();

      enter(input);
      expect(confirm).toHaveFocus();
      expect(command.execute).toHaveBeenCalledTimes(1);
    });

    it('drops an answer that comes after the text has changed, also when it was changed back', async () => {
      const arrive = slowReading();
      command.parse.mockResolvedValue(ready('create_ticket', { title: 'second reading' }));
      const input = renderPalette();
      ask(input, LOGIN);
      type(input, `${LOGIN}s`);
      type(input, LOGIN);
      expect(screen.getByText(UNREAD)).toBeInTheDocument();

      await arrive(ready('create_ticket', { title: 'first reading' }));
      expect(screen.getByText(UNREAD)).toBeInTheDocument();
      enter(input);
      expect(await screen.findByText('second reading')).toBeInTheDocument();
      expect(command.parse).toHaveBeenCalledTimes(2);
      expect(command.execute).not.toHaveBeenCalled();
    });

    it('reads nothing when there are only spaces', async () => {
      const input = renderPalette();
      ask(input, '   ');
      await pause();
      expect(command.parse).not.toHaveBeenCalled();
      expect(screen.queryByText('Reading')).not.toBeInTheDocument();
    });

    it('says why a reading failed, and reads again on Enter', async () => {
      command.parse
        .mockRejectedValueOnce(new Error('The connection was lost.'))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login' }));
      const input = renderPalette();
      ask(input, LOGIN);
      expect(await screen.findByRole('alert')).toHaveTextContent('The connection was lost.');

      enter(input);
      await screen.findByText('Press Enter to run');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(command.parse).toHaveBeenCalledTimes(2);
      expect(command.execute).not.toHaveBeenCalled();
    });

    it('shows the reading again after a failed run, and sends nothing for it', async () => {
      command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
      command.execute.mockResolvedValue({
        kind: 'error',
        code: 'handler_error',
        message: 'The database is locked.',
      });
      const input = renderPalette();
      ask(input, LOGIN);
      await screen.findByText('Press Enter to run');
      enter(input);
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

      expect(screen.getByText('Press Enter to run')).toBeInTheDocument();
      expect(input).toHaveFocus();
      expect(command.parse).toHaveBeenCalledTimes(1);
      expect(command.execute).toHaveBeenCalledTimes(1);
    });

    it('needs one more Enter to run again after a failed run', async () => {
      command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
      command.execute.mockResolvedValue({
        kind: 'error',
        code: 'handler_error',
        message: 'The database is locked.',
      });
      const input = renderPalette();
      ask(input, LOGIN);
      await screen.findByText('Press Enter to run');
      enter(input);
      await screen.findByRole('alert');

      enter(input);
      press(input);
      await pause();
      expect(screen.getByText('Press Enter to run')).toBeInTheDocument();
      expect(command.execute).toHaveBeenCalledTimes(1);

      enter(input);
      await waitFor(() => expect(command.execute).toHaveBeenCalledTimes(2));
    });

    it('takes a key that is held down as one press', async () => {
      command.parse.mockResolvedValue({
        kind: 'needs_confirmation',
        intent: 'fire_employee',
        entities: { employeeId: 'e-1' },
        summary: 'Fire Ada?',
        gateKind: 'destructive',
        pending: { intent: 'fire_employee', entities: {}, rawText: 'fire Ada', classifiedAt: '' },
      } satisfies IpcParseResult);
      const input = renderPalette();
      ask(input, 'fire Ada');
      const confirm = await screen.findByRole('button', { name: 'Confirm' });
      fireEvent.keyDown(input, { key: 'Enter', repeat: true });
      expect(confirm).not.toHaveFocus();

      enter(input);
      expect(confirm).toHaveFocus();
      // `fireEvent` answers false when the press was refused, which is what keeps the key from clicking.
      expect(fireEvent.keyDown(confirm, { key: 'Enter', repeat: true })).toBe(false);
      expect(fireEvent.keyDown(confirm, { key: 'Enter' })).toBe(true);
    });

    it('leaves the Enter that ends a composed word to the keyboard', async () => {
      const input = renderPalette();
      type(input, 'ファイル');
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
      await pause();
      expect(command.parse).not.toHaveBeenCalled();
    });

    it('fills in an earlier command without sending it', async () => {
      command.history.mockResolvedValue([entry('1', LOGIN)]);
      const input = renderPalette();
      await screen.findByText(LOGIN);
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      await pause(400);
      expect(input).toHaveValue(LOGIN);
      expect(command.parse).not.toHaveBeenCalled();

      type(input, '');
      fireEvent.click(await screen.findByRole('button', { name: /file a ticket for login/ }));
      await pause(400);
      expect(input).toHaveValue(LOGIN);
      expect(command.parse).not.toHaveBeenCalled();
    });

    it('never runs in one workspace what was read for another', async () => {
      command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
      const client = new QueryClient();
      const palette = (companyId: string) => (
        <QueryClientProvider client={client}>
          <CommandPalette open onOpenChange={onOpenChange} companyId={companyId} />
        </QueryClientProvider>
      );
      const { rerender } = render(palette('co-1'));
      const input = screen.getByRole('textbox', { name: 'Command input' });
      ask(input, LOGIN);
      await screen.findByText('Press Enter to run');

      // An import that ends while the palette is open opens the new workspace.
      rerender(palette('co-2'));
      expect(screen.getByText(UNREAD)).toBeInTheDocument();
      enter(input);
      await screen.findByText('Press Enter to run');
      expect(command.execute).not.toHaveBeenCalled();
      expect(command.parse).toHaveBeenLastCalledWith(
        expect.objectContaining({ companyId: 'co-2' }),
      );
    });

    it('tells a screen reader the reading, in a place that was there before', async () => {
      command.parse.mockResolvedValue(ready('create_ticket', { title: 'login' }));
      const input = renderPalette();
      type(input, LOGIN);
      const region = screen.getByText(UNREAD).closest('[aria-live="polite"]');
      expect(region).not.toBeNull();

      enter(input);
      await screen.findByText('Press Enter to run');
      expect(region).toBeInTheDocument();
      expect(region).toHaveTextContent('Ready to go');
    });
  });

  describe('choosing between several matches', () => {
    const TICKET = 'File a ticket for the login crash and assign it to Mike';

    function which(
      rawText: string,
      options: [id: string, label: string, detail?: string][],
      ambiguousWords = 'Mike',
    ): IpcParseResult {
      return {
        kind: 'needs_clarification',
        missing: 'assigneeId',
        prompt: `Multiple matches for "${ambiguousWords}". Which one?`,
        options: options.map(([, label]) => label),
        optionIds: options.map(([id]) => id),
        optionDetails: options.map(([, , detail = '']) => detail),
        ambiguousWords,
        pending: { intent: 'create_ticket', entities: {}, rawText, classifiedAt: '' },
      };
    }
    const mikes: [string, string][] = [
      ['e-1', 'Mike Chen'],
      ['e-2', 'Mike Ross'],
    ];
    const lastRequest = () => command.parse.mock.lastCall?.[0];

    it('keeps the whole command, reads it again with the choice, and runs nothing', async () => {
      command.parse
        .mockResolvedValueOnce(which(TICKET, mikes))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-2' }));
      const input = renderPalette();
      ask(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike Ross' }));

      expect(input).toHaveValue(`${TICKET} Ross`);
      await screen.findByText('Press Enter to run');
      expect(lastRequest()).toMatchObject({ text: `${TICKET} Ross`, chosenIds: ['e-2'] });
      expect(command.execute).not.toHaveBeenCalled();
    });

    it('takes the marked option on Enter, and still runs nothing', async () => {
      command.parse
        .mockResolvedValueOnce(which(TICKET, mikes))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-2' }));
      const input = renderPalette();
      ask(input, TICKET);
      await screen.findByRole('button', { name: 'Mike Ross' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      enter(input);

      expect(input).toHaveValue(`${TICKET} Ross`);
      await screen.findByText('Press Enter to run');
      expect(command.execute).not.toHaveBeenCalled();
    });

    it('goes on when the choice does not change the text', async () => {
      const names: [string, string][] = [
        ['e-1', 'Mike'],
        ['e-2', 'Mike Ross'],
      ];
      command.parse
        .mockResolvedValueOnce(which(TICKET, names))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-1' }));
      const input = renderPalette();
      ask(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike' }));

      expect(input).toHaveValue(TICKET);
      expect(screen.getByText('Reading')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Chosen: Mike');
      await screen.findByText('Press Enter to run');
      expect(screen.getByRole('status')).toHaveTextContent('Chosen: Mike');
      expect(lastRequest()).toMatchObject({ text: TICKET, chosenIds: ['e-1'] });
    });

    it('tells apart two matches with the same name', async () => {
      const names: [string, string, string][] = [
        ['e-1', 'Mike Ross', 'Designer'],
        ['e-2', 'Mike Ross', 'Engineer'],
      ];
      command.parse
        .mockResolvedValueOnce(which(TICKET, names))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-2' }));
      const input = renderPalette();
      ask(input, TICKET);
      expect(await screen.findByRole('button', { name: 'Mike Ross Designer' })).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: 'Mike Ross Engineer' }));

      // The detail is no part of the command, so the readout has to say it.
      expect(input).toHaveValue(`${TICKET} Ross`);
      expect(screen.getByRole('status')).toHaveTextContent('Chosen: Mike Ross, Engineer');
      await screen.findByText('Press Enter to run');
      expect(lastRequest()).toMatchObject({ chosenIds: ['e-2'] });
    });

    it('says which one was chosen as long as the text does not, and in a place that was there before', async () => {
      const written = `${TICKET} Ross`;
      const names: [string, string, string][] = [
        ['e-1', 'Mike Ross', 'Designer'],
        ['e-2', 'Mike Ross', 'Engineer'],
      ];
      command.parse
        .mockResolvedValueOnce(which(written, names, 'Mike Ross'))
        .mockResolvedValue(ready('create_ticket', { title: 'login crash', assigneeId: 'e-2' }));
      const input = renderPalette();
      ask(input, written);
      // A screen reader announces changes only in a live region that is already on the page.
      const status = screen.getByRole('status');
      expect(status).toBeEmptyDOMElement();

      fireEvent.click(await screen.findByRole('button', { name: 'Mike Ross Engineer' }));
      expect(input).toHaveValue(written);
      expect(status).toHaveTextContent('Chosen: Mike Ross, Engineer');

      type(input, `${written}!`);
      expect(status).toBeEmptyDOMElement();
    });

    it('says nothing about a choice the text shows', async () => {
      command.parse
        .mockResolvedValueOnce(which(TICKET, mikes))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-2' }));
      const input = renderPalette();
      ask(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike Ross' }));
      await screen.findByText('Press Enter to run');
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('keeps the first choice while asking about something else', async () => {
      command.parse
        .mockResolvedValueOnce(
          which(
            'Assign login to Mike',
            [
              ['t-1', 'Login crash'],
              ['t-2', 'Login page'],
            ],
            'login',
          ),
        )
        .mockResolvedValueOnce(which('Assign Login page to Mike', mikes))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'x' }));
      const input = renderPalette();
      ask(input, 'Assign login to Mike');
      fireEvent.click(await screen.findByRole('button', { name: 'Login page' }));
      expect(input).toHaveValue('Assign Login page to Mike');
      fireEvent.click(await screen.findByRole('button', { name: 'Mike Ross' }));
      expect(input).toHaveValue('Assign Login page to Mike Ross');

      await screen.findByText('Press Enter to run');
      expect(lastRequest()).toMatchObject({ chosenIds: ['t-2', 'e-2'] });
    });

    it('forgets the choice once the command is edited', async () => {
      command.parse
        .mockResolvedValueOnce(which(TICKET, mikes))
        .mockResolvedValue(ready('create_ticket', { title: 'login crash' }));
      const input = renderPalette();
      ask(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike Ross' }));
      await screen.findByText('Press Enter to run');

      ask(input, `${TICKET} today`);
      await waitFor(() => expect(command.parse).toHaveBeenCalledTimes(3));
      expect(lastRequest().text).toBe(`${TICKET} today`);
      expect(lastRequest().chosenIds).toBeUndefined();
    });

    it('does not bring a choice back with the text it was made for', async () => {
      const names: [string, string][] = [
        ['e-1', 'Mike'],
        ['e-2', 'Mike Ross'],
      ];
      command.parse
        .mockResolvedValueOnce(which(TICKET, names))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-1' }))
        .mockResolvedValue(which(TICKET, names));
      const input = renderPalette();
      ask(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike' }));
      await screen.findByText('Press Enter to run');

      type(input, `${TICKET}s`);
      type(input, TICKET);
      // Until the text has been read again, Enter must not run the earlier choice.
      expect(screen.queryByText('Press Enter to run')).not.toBeInTheDocument();
      enter(input);
      expect(command.execute).not.toHaveBeenCalled();

      expect(await screen.findByRole('button', { name: 'Mike' })).toBeEnabled();
      expect(lastRequest().text).toBe(TICKET);
      expect(lastRequest().chosenIds).toBeUndefined();
    });

    it('moves between the options of an earlier command once it has been read', async () => {
      command.history.mockResolvedValue([entry('2', TICKET), entry('1', 'first command')]);
      command.parse
        .mockResolvedValueOnce(which(TICKET, mikes))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-2' }));
      const input = renderPalette();
      await screen.findByText(TICKET);
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      enter(input);
      await screen.findByRole('button', { name: 'Mike Ross' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      enter(input);

      await screen.findByText('Press Enter to run');
      expect(lastRequest()).toMatchObject({ text: `${TICKET} Ross`, chosenIds: ['e-2'] });
    });

    it('keeps the choice when its reading failed and Enter reads again', async () => {
      command.parse
        .mockResolvedValueOnce(which(TICKET, mikes))
        .mockRejectedValueOnce(new Error('The connection was lost.'))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-2' }));
      const input = renderPalette();
      ask(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike Ross' }));
      await screen.findByRole('alert');
      enter(input);

      await screen.findByText('Press Enter to run');
      expect(lastRequest()).toMatchObject({ text: `${TICKET} Ross`, chosenIds: ['e-2'] });
    });

    it('does not bring a choice back when the same text is recalled from the history', async () => {
      const names: [string, string][] = [
        ['e-1', 'Mike'],
        ['e-2', 'Mike Ross'],
      ];
      command.history.mockResolvedValue([entry('1', TICKET)]);
      command.parse
        .mockResolvedValueOnce(which(TICKET, names))
        .mockResolvedValueOnce(ready('create_ticket', { title: 'login crash', assigneeId: 'e-1' }))
        .mockResolvedValue(which(TICKET, names));
      const input = renderPalette();
      await screen.findByText(TICKET);
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      enter(input);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike' }));
      await screen.findByText('Press Enter to run');

      type(input, '');
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(input).toHaveValue(TICKET);
      enter(input);
      expect(await screen.findByRole('button', { name: 'Mike' })).toBeEnabled();
      expect(lastRequest().chosenIds).toBeUndefined();
    });
  });

  it('walks back through more than one earlier command', async () => {
    command.history.mockResolvedValue([entry('2', 'second command'), entry('1', 'first command')]);
    command.parse.mockReturnValue(new Promise(() => undefined));
    const input = renderPalette();
    await screen.findByText('second command');

    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input).toHaveValue('second command');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input).toHaveValue('first command');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveValue('');
  });
});
