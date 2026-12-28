/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Employee } from '@team-x/shared-types';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
const providers = vi.fn();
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
    { id: 'rt-1', name: 'Local shell', kind: 'bash', enabled: true, boundEmployeeIds: ['emp-1'] },
    { id: 'rt-2', name: 'Remote', kind: 'http', enabled: false, boundEmployeeIds: [] },
  ]);
  providers.mockResolvedValue([
    { id: 'ollama-local', name: 'Ollama (Local)', kind: 'ollama', enabled: false },
    { id: 'anthropic', name: 'Anthropic', kind: 'anthropic', enabled: true },
  ]);
  (window as unknown as { teamx: unknown }).teamx = {
    runtimeProfiles: { list, bindEmployee },
    roles: { list: async () => TEST_ROLES },
    providers: { list: providers },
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

  const withProvider = (who: Partial<Employee>) => (
    <EmployeeProfileDialog
      companyId="co-1"
      employee={{ ...ada, ...who }}
      employees={[ada]}
      currentManagerId={null}
      open
      onOpenChange={onOpenChange}
      onSave={onSave}
    />
  );
  const labels = (name: string) =>
    within(screen.getByLabelText(name))
      .getAllByRole('option')
      .map((option) => option.textContent);

  it('offers the providers by name, and says which one is off or gone', async () => {
    show(withProvider({ providerPref: 'groq' }));
    // Nothing is known of it until the list is there.
    expect(labels('Provider')).toEqual(['Workspace default', 'groq']);
    await screen.findByRole('option', { name: 'Anthropic' });
    expect(labels('Provider')).toEqual([
      'Workspace default',
      'Ollama (Local) (off)',
      'Anthropic',
      'groq (removed)',
    ]);
    expect(screen.getByLabelText('Provider')).toHaveValue('groq');
  });

  // Every provider that somebody adds gets such an id. It hid the word that counts.
  it('says that one is gone without showing its id', async () => {
    show(withProvider({ providerPref: 'dc92a4c1-6977-49a3-9b11-8aa9a1de849e' }));
    expect(labels('Provider')).toEqual(['Workspace default', 'Loading']);
    await screen.findByRole('option', { name: 'Anthropic' });
    expect(labels('Provider')).toEqual([
      'Workspace default',
      'Ollama (Local) (off)',
      'Anthropic',
      'Removed provider',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ providerPref: 'dc92a4c1-6977-49a3-9b11-8aa9a1de849e' }),
      ),
    );
  });

  it('says which runtime is off, because nothing takes its place', async () => {
    show(dialog);
    await screen.findByRole('option', { name: 'Remote, http (off)' });
    expect(labels('Runtime profile')).toEqual(['None', 'Local shell, bash', 'Remote, http (off)']);
  });

  it('empties the model with another provider, which would not know its name', async () => {
    show(withProvider({ providerPref: 'ollama-local', modelPref: 'llama3.1:8b' }));
    await screen.findByRole('option', { name: 'Anthropic' });
    const choose = (value: string) =>
      fireEvent.change(screen.getByLabelText('Provider'), { target: { value } });
    expect(screen.getByLabelText('Model')).toHaveValue('llama3.1:8b');
    choose('anthropic');
    expect(screen.getByLabelText('Model')).toHaveValue('');
    choose('ollama-local');
    expect(screen.getByLabelText('Model')).toHaveValue('llama3.1:8b');
    choose('anthropic');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ providerPref: 'anthropic', modelPref: null }),
      ),
    );
  });

  it('sends the workspace default as no provider', async () => {
    show(withProvider({ providerPref: 'groq' }));
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ providerPref: null })),
    );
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
