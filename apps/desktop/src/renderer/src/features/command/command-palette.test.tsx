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

function ready(intent: 'create_ticket' | 'show_view', entities: Record<string, string>) {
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

beforeEach(() => {
  vi.resetAllMocks();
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
    type(input, 'file a ticket for login');
    await screen.findByText('Press Enter to run');

    type(input, 'file a ticket for login errors');
    fireEvent.keyDown(input, { key: 'Enter' });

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
    type(input, 'fire Ada');
    const confirm = await screen.findByRole('button', { name: 'Confirm' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(input).toHaveFocus();

    fireEvent.keyDown(input, { key: 'Enter' });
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
    type(input, 'show me the org chart');
    await screen.findByText('Press Enter to run');
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(useAppStore.getState().activeView).toBe('org'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('opens a view from a slash command without asking the classifier', () => {
    const input = renderPalette();
    type(input, '/show user-guide');
    fireEvent.keyDown(input, { key: 'Enter' });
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
    type(input, 'file a ticket for login');
    await screen.findByText('Press Enter to run');
    fireEvent.keyDown(input, { key: 'Enter' });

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
    type(input, 'file a ticket for login');
    await screen.findByText('Press Enter to run');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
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
      type(input, TICKET);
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
      type(input, TICKET);
      await screen.findByRole('button', { name: 'Mike Ross' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'Enter' });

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
      type(input, TICKET);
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
      type(input, TICKET);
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
      type(input, written);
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
      type(input, TICKET);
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
      type(input, 'Assign login to Mike');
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
      type(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike Ross' }));
      await screen.findByText('Press Enter to run');

      type(input, `${TICKET} today`);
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
      type(input, TICKET);
      fireEvent.click(await screen.findByRole('button', { name: 'Mike' }));
      await screen.findByText('Press Enter to run');

      type(input, `${TICKET}s`);
      type(input, TICKET);
      // Until the text has been read again, Enter must not run the earlier choice.
      expect(screen.queryByText('Press Enter to run')).not.toBeInTheDocument();
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(command.execute).not.toHaveBeenCalled();

      expect(await screen.findByRole('button', { name: 'Mike' })).toBeEnabled();
      expect(lastRequest().text).toBe(TICKET);
      expect(lastRequest().chosenIds).toBeUndefined();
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
      fireEvent.click(await screen.findByRole('button', { name: 'Mike' }));
      await screen.findByText('Press Enter to run');

      type(input, '');
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(input).toHaveValue(TICKET);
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
