/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EmployeeProfileDialog } from './employee-profile-dialog.js';
import { FireDialog } from './fire-dialog.js';
import { PromoteDialog } from './promote-dialog.js';

import { employee } from '@/test/harness.js';
import { TEST_ROLES } from '@/test/roles.js';

const ada = employee({
  id: 'emp-1',
  name: 'Ada Voss',
  title: 'Backend Developer',
  roleId: 'backend-developer',
  level: 'ic',
});

const list = vi.fn();
const bindEmployee = vi.fn();
const onSave = vi.fn();
const onOpenChange = vi.fn();

function show(dialog: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{dialog}</QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  onSave.mockResolvedValue(undefined);
  list.mockResolvedValue([
    { id: 'rt-1', name: 'Local shell', kind: 'command', boundEmployeeIds: ['emp-1'] },
    { id: 'rt-2', name: 'Remote', kind: 'http', boundEmployeeIds: [] },
  ]);
  (window as unknown as { teamx: unknown }).teamx = {
    runtimeProfiles: { list, bindEmployee },
    roles: { list: async () => TEST_ROLES },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
});

describe('EmployeeProfileDialog', () => {
  const dialog = (
    <EmployeeProfileDialog
      companyId="co-1"
      employee={ada}
      employees={[ada]}
      currentManagerId={null}
      open
      onOpenChange={onOpenChange}
      onSave={onSave}
    />
  );

  async function changeRuntime() {
    const select = screen.getByLabelText('Runtime profile');
    await waitFor(() => expect(select).toHaveValue('rt-1'));
    fireEvent.change(select, { target: { value: 'rt-2' } });
  }

  it('binds a runtime profile on Save, not while choosing', async () => {
    bindEmployee.mockResolvedValue(undefined);
    show(dialog);
    await changeRuntime();
    expect(bindEmployee).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(bindEmployee.mock.calls[0]?.[0]).toEqual({
      companyId: 'co-1',
      employeeId: 'emp-1',
      runtimeProfileId: 'rt-2',
    });
  });

  it('shows a failed binding and saves nothing else', async () => {
    bindEmployee.mockRejectedValue(new Error('That runtime is disabled.'));
    show(dialog);
    await changeRuntime();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That runtime is disabled.');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('follows the role with the title until someone writes one', async () => {
    show(dialog);
    await screen.findByRole('option', { name: 'Tech Lead' });
    const title = screen.getByLabelText('Title');
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'tech-lead' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'vp-engineering' } });
    expect(title).toHaveValue('VP of Engineering');
    fireEvent.change(title, { target: { value: 'Platform owner' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'tech-lead' } });
    expect(title).toHaveValue('Platform owner');
  });

  it('sends blank preferences as null', async () => {
    show(dialog);
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ modelPref: null, providerPref: null, managerId: null }),
      ),
    );
  });
});

describe('PromoteDialog', () => {
  it('needs a different role before it can promote', async () => {
    const onPromote = vi.fn().mockResolvedValue(undefined);
    show(<PromoteDialog employee={ada} open onOpenChange={onOpenChange} onPromote={onPromote} />);
    const submit = screen.getByRole('button', { name: 'Confirm promote' });
    expect(submit).toBeDisabled();
    await screen.findByRole('option', { name: 'Tech Lead' });
    fireEvent.change(screen.getByLabelText('New role'), { target: { value: 'tech-lead' } });
    fireEvent.click(submit);
    await waitFor(() => expect(onPromote).toHaveBeenCalledWith('emp-1', 'tech-lead'));
  });
});

describe('FireDialog', () => {
  it('fires only after the exact name is typed', async () => {
    const onFire = vi.fn().mockResolvedValue(undefined);
    show(<FireDialog employee={ada} open onOpenChange={onOpenChange} onFire={onFire} />);
    const submit = screen.getByRole('button', { name: 'Confirm fire' });
    const input = screen.getByLabelText('Type the employee name to confirm');
    fireEvent.change(input, { target: { value: 'ada voss' } });
    expect(submit).toBeDisabled();
    fireEvent.change(input, { target: { value: 'Ada Voss' } });
    fireEvent.click(submit);
    await waitFor(() => expect(onFire).toHaveBeenCalledWith('emp-1'));
  });

  it('shows why firing failed', () => {
    show(
      <FireDialog
        employee={ada}
        open
        onOpenChange={onOpenChange}
        onFire={vi.fn()}
        error="Ada Voss still leads a project."
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Ada Voss still leads a project.');
  });
});
