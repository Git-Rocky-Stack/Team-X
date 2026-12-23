/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HireDialog } from './hire-dialog.js';

import { TEST_ROLES } from '@/test/roles';

const manager = { id: 'emp-cto', name: 'Mara Lind', title: 'CTO' };

let list: ReturnType<typeof vi.fn>;
let roles: ReturnType<typeof vi.fn>;
let onOpenChange: ReturnType<typeof vi.fn<(open: boolean) => void>>;
let create: ReturnType<typeof vi.fn>;
let setManager: ReturnType<typeof vi.fn>;
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function renderDialog() {
  render(<HireDialog open onOpenChange={onOpenChange} companyId="co-1" />, { wrapper });
  await screen.findAllByRole('radio');
}

function roleOptions(): HTMLElement[] {
  return screen.getAllByRole('radio');
}

beforeEach(() => {
  list = vi.fn().mockResolvedValue([]);
  roles = vi.fn().mockResolvedValue(TEST_ROLES);
  onOpenChange = vi.fn();
  create = vi.fn().mockResolvedValue({ employeeId: 'emp-new' });
  setManager = vi.fn().mockResolvedValue(undefined);
  (window as unknown as { teamx: unknown }).teamx = {
    employees: { list, create, setManager },
    roles: { list: roles },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

describe('HireDialog role catalog', () => {
  it('offers every role in the pack', async () => {
    await renderDialog();
    expect(
      roleOptions()
        .map((option) => option.getAttribute('data-hire-role'))
        .sort(),
    ).toEqual(TEST_ROLES.map((role) => role.id).sort());
  });

  it('groups roles by level, most senior first', async () => {
    await renderDialog();
    const groups = screen.getAllByRole('group');
    const labels = groups.map((group) => group.getAttribute('aria-label'));
    expect(labels).toEqual([
      'Officers',
      'Senior management',
      'Management',
      'Supervisors',
      'Leads',
      'Individual contributors',
    ]);
    const officer = groups[0] as HTMLElement;
    expect(within(officer).getAllByRole('radio')).toHaveLength(2);
    expect(within(officer).getByRole('radio', { name: /Chief Executive Officer/ })).toBeVisible();
  });

  it('says that the roles are loading, and offers a retry when they could not be', async () => {
    let failLoading: (reason: Error) => void = () => undefined;
    const loading = new Promise<never>((_resolve, reject) => {
      failLoading = reject;
    });
    roles.mockReturnValueOnce(loading);
    render(<HireDialog open onOpenChange={onOpenChange} companyId="co-1" />, { wrapper });
    expect(screen.getByText('Loading roles')).toBeInTheDocument();
    failLoading(new Error('No role pack.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findAllByRole('radio')).toHaveLength(TEST_ROLES.length);
  });

  it('filters the catalog by search text and reports when nothing matches', async () => {
    await renderDialog();
    const search = screen.getByRole('searchbox', { name: /search roles/i });
    fireEvent.change(search, { target: { value: 'engineer' } });
    const visible = roleOptions();
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(TEST_ROLES.length);
    for (const option of visible) {
      expect(option.closest('label')?.textContent?.toLowerCase()).toContain('engineer');
    }

    fireEvent.change(search, { target: { value: 'zzz-no-such-role' } });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByText(/no roles match/i)).toBeInTheDocument();
  });

  it('lights the chosen role and no other', async () => {
    await renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    const row = (name: RegExp) => screen.getByRole('radio', { name }).closest('label');
    expect(row(/Data Engineering Manager/)).toHaveClass('display-row-active');
    expect(row(/Chief Executive Officer/)).not.toHaveClass('display-row-active');
  });

  it('hires with the chosen role id through employees.create', async () => {
    await renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    expect(screen.getByRole('radio', { name: /Data Engineering Manager/ })).toBeChecked();
    const nameInput = screen.getByLabelText(/employee name/i);
    expect(nameInput).toHaveValue('Data Engineering Manager');
    fireEvent.change(nameInput, { target: { value: 'Iris Kovac' } });

    fireEvent.click(screen.getByRole('button', { name: /confirm hire/i }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        companyId: 'co-1',
        roleId: 'data-engineering-manager',
        name: 'Iris Kovac',
        managerId: null,
      }),
    );
    expect(setManager).not.toHaveBeenCalled();
  });

  it('follows the role with the name until someone types one', async () => {
    await renderDialog();
    const nameInput = screen.getByLabelText(/employee name/i);
    fireEvent.click(screen.getByRole('radio', { name: /Chief Executive Officer/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    expect(nameInput).toHaveValue('Data Engineering Manager');

    fireEvent.change(nameInput, { target: { value: 'Iris Kovac' } });
    fireEvent.click(screen.getByRole('radio', { name: /Chief Executive Officer/ }));
    expect(nameInput).toHaveValue('Iris Kovac');
  });

  it('hires someone into the reporting line in one step', async () => {
    list.mockResolvedValue([manager]);
    await renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    await screen.findByRole('option', { name: 'Mara Lind, CTO' });
    fireEvent.change(screen.getByLabelText(/reports to/i), { target: { value: 'emp-cto' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm hire/i }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(create).toHaveBeenCalledExactlyOnceWith({
      companyId: 'co-1',
      roleId: 'data-engineering-manager',
      name: 'Data Engineering Manager',
      managerId: 'emp-cto',
    });
    expect(setManager).not.toHaveBeenCalled();
  });

  it('keeps the form open and says why when hiring fails', async () => {
    create.mockRejectedValue(new Error('The role pack is missing.'));
    await renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    fireEvent.click(screen.getByRole('button', { name: /confirm hire/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The role pack is missing.');
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
