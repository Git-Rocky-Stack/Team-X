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
