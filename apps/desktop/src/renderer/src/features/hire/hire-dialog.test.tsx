/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HireDialog } from './hire-dialog.js';

import { ROLE_OPTIONS } from '@/hooks/use-roles.js';

const manager = { id: 'emp-cto', name: 'Mara Lind', title: 'CTO' };

let list: ReturnType<typeof vi.fn>;
let onOpenChange: ReturnType<typeof vi.fn<(open: boolean) => void>>;
let create: ReturnType<typeof vi.fn>;
let setManager: ReturnType<typeof vi.fn>;
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderDialog() {
  return render(<HireDialog open onOpenChange={onOpenChange} companyId="co-1" />, { wrapper });
}

function roleOptions(): HTMLElement[] {
  return screen.getAllByRole('radio');
}

beforeEach(() => {
  list = vi.fn().mockResolvedValue([]);
  onOpenChange = vi.fn();
  create = vi.fn().mockResolvedValue({ employeeId: 'emp-new' });
  setManager = vi.fn().mockResolvedValue(undefined);
  (window as unknown as { teamx: unknown }).teamx = {
    employees: { list, create, setManager },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

describe('HireDialog role catalog', () => {
  it('offers every role in the catalog, not a hard-coded subset', () => {
    renderDialog();
    expect(roleOptions()).toHaveLength(ROLE_OPTIONS.length);
    expect(ROLE_OPTIONS.length).toBe(55);
    expect(screen.getByRole('radio', { name: /VP of Engineering/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Tech Lead/ })).toBeInTheDocument();
  });

  it('groups roles by level, most senior first', () => {
    renderDialog();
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
    expect(within(officer).getAllByRole('radio')).toHaveLength(
      ROLE_OPTIONS.filter((role) => role.level === 'officer').length,
    );
    expect(within(officer).getByRole('radio', { name: /Chief Executive Officer/ })).toBeVisible();
  });

  it('never lists system pseudo-roles', () => {
    renderDialog();
    expect(screen.queryByRole('radio', { name: /system/i })).toBeNull();
    for (const option of roleOptions()) {
      expect(option.getAttribute('data-hire-role')).not.toMatch(/^system-/);
    }
  });

  it('filters the catalog by search text and reports when nothing matches', () => {
    renderDialog();
    const search = screen.getByRole('searchbox', { name: /search roles/i });
    fireEvent.change(search, { target: { value: 'engineer' } });
    const visible = roleOptions();
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(ROLE_OPTIONS.length);
    for (const option of visible) {
      expect(option.closest('label')?.textContent?.toLowerCase()).toContain('engineer');
    }

    fireEvent.change(search, { target: { value: 'zzz-no-such-role' } });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByText(/no roles match/i)).toBeInTheDocument();
  });

  it('lights the chosen role and no other', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    const row = (name: RegExp) => screen.getByRole('radio', { name }).closest('label');
    expect(row(/Data Engineering Manager/)).toHaveClass('display-row-active');
    expect(row(/Chief Executive Officer/)).not.toHaveClass('display-row-active');
  });

  it('hires with the chosen role id through employees.create', async () => {
    renderDialog();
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
      }),
    );
    expect(setManager).not.toHaveBeenCalled();
  });

  it('follows the role with the name until someone types one', () => {
    renderDialog();
    const nameInput = screen.getByLabelText(/employee name/i);
    fireEvent.click(screen.getByRole('radio', { name: /Chief Executive Officer/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    expect(nameInput).toHaveValue('Data Engineering Manager');

    fireEvent.change(nameInput, { target: { value: 'Iris Kovac' } });
    fireEvent.click(screen.getByRole('radio', { name: /Chief Executive Officer/ }));
    expect(nameInput).toHaveValue('Iris Kovac');
  });

  it('sets the manager once the employee exists', async () => {
    list.mockResolvedValue([manager]);
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    await screen.findByRole('option', { name: 'Mara Lind, CTO' });
    fireEvent.change(screen.getByLabelText(/reports to/i), { target: { value: 'emp-cto' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm hire/i }));
    await waitFor(() =>
      expect(setManager).toHaveBeenCalledWith({ employeeId: 'emp-new', managerId: 'emp-cto' }),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('never hires twice when only the reporting line failed', async () => {
    list.mockResolvedValue([manager]);
    setManager.mockRejectedValueOnce(new Error('That would make a loop.'));
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    await screen.findByRole('option', { name: 'Mara Lind, CTO' });
    fireEvent.change(screen.getByLabelText(/reports to/i), { target: { value: 'emp-cto' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm hire/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Data Engineering Manager is hired, but has no manager yet. That would make a loop.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Set manager' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(create).toHaveBeenCalledTimes(1);
    expect(setManager).toHaveBeenCalledTimes(2);
  });

  it('keeps the form open and says why when hiring fails', async () => {
    create.mockRejectedValue(new Error('The role pack is missing.'));
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Data Engineering Manager/ }));
    fireEvent.click(screen.getByRole('button', { name: /confirm hire/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The role pack is missing.');
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
