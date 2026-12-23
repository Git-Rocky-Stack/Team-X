/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { OrgChartView } from './org-chart-view.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, renderView } from '@/test/harness';

const ada = employee();
const bo = employee({ id: 'emp-bo', name: 'Bo Lind', title: 'QA Engineer', level: 'ic' });
const CHART = {
  employees: [ada, bo],
  edges: [{ managerId: ada.id, reportId: bo.id }],
  rootIds: [ada.id],
};

function setup({
  get = async () => CHART as unknown,
  setManager = vi.fn().mockResolvedValue(undefined),
  companyId = 'co-1' as string | null,
} = {}) {
  const bridge = installBridge({ orgchart: { get }, employees: { setManager } });
  const { container } = renderView(<OrgChartView companyId={companyId} />);
  const state = () =>
    container.querySelector('[data-org-chart-view]')?.getAttribute('data-org-chart-state');
  return { ...bridge, setManager, state };
}

const person = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^${name}`) }).then((row) => {
    const item = row.closest('li');
    if (!item) throw new Error(`${name} is not in the chart`);
    return item;
  });

describe('OrgChartView', () => {
  it('asks for a workspace, and says when it is loading or empty', async () => {
    expect(setup({ companyId: null }).state()).toBe('no-company');
    const { state } = setup({ get: async () => ({ employees: [], edges: [], rootIds: [] }) });
    expect(state()).toBe('loading');
    expect(await screen.findByText('No employees yet')).toBeInTheDocument();
    expect(state()).toBe('empty');
  });

  it('can retry a failed load', async () => {
    const get = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue(CHART);
    setup({ get });
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await person('Ada Reyes')).toBeInTheDocument();
  });

  it('nests reports under their manager', async () => {
    setup();
    const manager = await person('Ada Reyes');
    expect(within(manager).getByText('1 report')).toBeInTheDocument();
    expect(within(manager).getByText('Bo Lind')).toBeInTheDocument();
  });

  it('opens a chat from a person', async () => {
    setup();
    const row = await person('Bo Lind');
    await userEvent.click(within(row).getByRole('button', { name: 'Chat' }));
    expect(useAppStore.getState().selectedEmployeeId).toBe(bo.id);
  });

  it('moves a person to nobody and reports the change', async () => {
    const { setManager } = setup();
    await person('Bo Lind');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Reassign manager for Bo Lind' }),
      'Reports to nobody',
    );
    expect(setManager).toHaveBeenCalledWith({ employeeId: bo.id, managerId: null });
    expect(await screen.findByText('Reporting line updated.')).toBeInTheDocument();
  });

  it('says why a move was refused', async () => {
    setup({ setManager: vi.fn().mockRejectedValue(new Error('That would be a loop.')) });
    await person('Ada Reyes');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Reassign manager for Ada Reyes' }),
      'Reports to Bo Lind',
    );
    expect(
      await screen.findByText('Could not update reporting line. That would be a loop.'),
    ).toBeInTheDocument();
  });

  it('follows changes made elsewhere', async () => {
    const get = vi.fn().mockResolvedValue(CHART);
    const { emit } = setup({ get });
    await person('Ada Reyes');
    emit({ type: 'employee.fired', companyId: 'co-2' });
    expect(get).toHaveBeenCalledTimes(1);
    emit({ type: 'employee.fired', companyId: 'co-1' });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });
});
