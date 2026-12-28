/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { ScheduleItem, Ticket } from '@team-x/shared-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ScheduleView } from './schedule-view.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, renderView } from '@/test/harness';

const today = new Date();
/** That time today, with the seconds a time field cannot show. */
const at = (hour: number, second = 0) =>
  new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, 0, second).getTime();

const entry = {
  id: 'item-1',
  companyId: 'co-1',
  title: 'Review the launch',
  description: 'Bring the numbers',
  kind: 'task',
  status: 'scheduled',
  priority: 'high',
  startsAt: at(9, 30),
  endsAt: null,
  reminderAt: null,
  ticketId: 'tick-1',
  projectId: null,
  goalId: null,
  assigneeId: 'emp-1',
  sourceKind: 'manual',
} as ScheduleItem;

const update = vi.fn();
const create = vi.fn();

function open(items: ScheduleItem[]) {
  installBridge({ schedule: { list: async () => items, update, create } });
  renderView(
    <ScheduleView
      companyId="co-1"
      employees={[employee({ id: 'emp-1', name: 'Ada' }), employee({ id: 'emp-2', name: 'Ben' })]}
      tickets={[{ id: 'tick-1', title: 'Launch page' } as Ticket]}
      projects={[]}
      goals={[]}
    />,
  );
}

beforeEach(() => {
  update.mockReset().mockResolvedValue(undefined);
  create.mockReset().mockResolvedValue({ scheduleItemId: 'item-2', wakeupRequestId: null });
});

describe('editing a schedule entry', () => {
  async function edit() {
    open([entry]);
    fireEvent.click(await screen.findByRole('button', { name: /^Review the launch/ }));
    const panel = await screen.findByRole('dialog', { name: 'Schedule entry' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }));
    return within(panel);
  }

  it('opens with what is stored', async () => {
    const panel = await edit();
    expect(panel.getByLabelText('Title')).toHaveValue('Review the launch');
    expect(panel.getByLabelText('Description')).toHaveValue('Bring the numbers');
    expect(panel.getByLabelText('Priority')).toHaveValue('high');
    expect(panel.getByLabelText('Start time')).toHaveValue('09:00');
    expect(panel.getByLabelText('Assignee')).toHaveValue('emp-1');
    expect(panel.getByLabelText('Which ticket')).toHaveValue('tick-1');
    expect(panel.getByRole('button', { name: 'Save Entry' })).toBeDisabled();
  });

  it('sends only what changed', async () => {
    const panel = await edit();
    fireEvent.change(panel.getByLabelText('Start time'), { target: { value: '14:00' } });
    fireEvent.change(panel.getByLabelText('Linked to'), { target: { value: 'none' } });
    fireEvent.click(panel.getByRole('button', { name: 'Save Entry' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        scheduleItemId: 'item-1',
        startsAt: at(14),
        ticketId: null,
      }),
    );
    expect(await panel.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('keeps the form and says why when saving fails', async () => {
    update.mockRejectedValue(new Error('The database is locked.'));
    const panel = await edit();
    fireEvent.change(panel.getByLabelText('Title'), { target: { value: 'Launch review' } });
    fireEvent.click(panel.getByRole('button', { name: 'Save Entry' }));
    expect(await panel.findByRole('alert')).toHaveTextContent('The database is locked.');
    expect(panel.getByLabelText('Title')).toHaveValue('Launch review');
  });

  it('does not save an entry that ends before it starts', async () => {
    const panel = await edit();
    fireEvent.change(panel.getByLabelText('End date'), { target: { value: '2020-01-01' } });
    expect(panel.getByText('Ends before it starts.')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Save Entry' })).toBeDisabled();
  });

  it('is not offered for a date that belongs to a ticket, or for a finished entry', async () => {
    open([
      { ...entry, id: 'due-1', title: 'Launch page', sourceKind: 'ticket_due' },
      { ...entry, id: 'item-3', title: 'Old review', status: 'completed' },
    ]);
    for (const title of [/^Launch page/, /^Old review/]) {
      fireEvent.click(await screen.findByRole('button', { name: title }));
      const panel = await screen.findByRole('dialog', { name: 'Schedule entry' });
      expect(within(panel).queryByRole('button', { name: 'Edit' })).toBeNull();
      fireEvent.click(within(panel).getByRole('button', { name: 'Close detail' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });
});

it('opens the entry a reminder leads to, and lets go of it when it is closed', async () => {
  open([entry]);
  act(() => useAppStore.getState().setActiveScheduleItemId('item-1'));
  const panel = await screen.findByRole('dialog', { name: 'Schedule entry' });
  expect(within(panel).getByRole('heading', { name: 'Review the launch' })).toBeInTheDocument();
  fireEvent.click(within(panel).getByRole('button', { name: 'Close detail' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(useAppStore.getState().activeScheduleItemId).toBeNull();
});

it.each([
  ['another view', () => useAppStore.getState().setActiveView('tickets')],
  ['the board of projects', () => useAppStore.getState().setProjectsSubview('kanban')],
  ['another workspace', () => useAppStore.getState().setCompanyId('co-2')],
  ['Settings', () => useAppStore.getState().openSettingsSection('providers')],
])('does not come back to an open entry from %s', (_place, leave) => {
  installBridge();
  useAppStore.setState({ companyId: 'co-1', activeScheduleItemId: 'item-1' });
  leave();
  expect(useAppStore.getState().activeScheduleItemId).toBeNull();
});

it('says where a reminder appears', async () => {
  open([]);
  fireEvent.click(await screen.findByRole('button', { name: 'Schedule Work' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Schedule work' }));
  expect(dialog.getByLabelText('Reminder date')).toHaveAccessibleDescription(
    'It shows in your Queue at this time. The Queue shows reminders of the workspace that is open.',
  );
});

it('schedules new work', async () => {
  open([]);
  fireEvent.click(await screen.findByRole('button', { name: 'Schedule Work' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Schedule work' }));
  fireEvent.change(dialog.getByLabelText('Title'), { target: { value: ' Plan the week ' } });
  fireEvent.change(dialog.getByLabelText('Assignee'), { target: { value: 'emp-2' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Schedule Work' }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'co-1',
        title: 'Plan the week',
        startsAt: at(9),
        assigneeId: 'emp-2',
        ticketId: null,
      }),
    ),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
