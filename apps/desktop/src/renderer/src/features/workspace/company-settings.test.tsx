/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Company } from '@team-x/shared-types';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CompanySettings } from './company-settings.js';

import { useAppStore } from '@/store/app-store.js';

const acme: Company = {
  id: 'acme',
  name: 'Acme',
  slug: 'acme',
  status: 'running',
  icon: null,
  theme: 'dark',
  createdAt: 1,
  settings: { theme: 'dark', defaultProviderId: 'p-1', mission: 'Ship' },
};
const zeta: Company = { ...acme, id: 'zeta', name: 'Zeta', slug: 'zeta' };
const gone: Company = { ...acme, id: 'gone', name: 'Gone', slug: 'gone', status: 'archived' };

const companies = { update: vi.fn(), archive: vi.fn(), delete: vi.fn() };
const onOpenChange = vi.fn();
let client: QueryClient;

function renderSettings(company: Company | null = acme) {
  return render(
    <QueryClientProvider client={client}>
      <CompanySettings open onOpenChange={onOpenChange} company={company} />
    </QueryClientProvider>,
  );
}

const save = () => screen.getByRole('button', { name: 'Save changes' });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const cached = () => client.getQueryData<Company[]>(['companies']) ?? [];

beforeEach(() => {
  vi.resetAllMocks();
  for (const call of Object.values(companies)) call.mockResolvedValue(undefined);
  (window as unknown as { teamx: unknown }).teamx = {
    companies,
    providers: {
      list: vi.fn().mockResolvedValue([
        { id: 'p-1', name: 'Local', kind: 'ollama', enabled: true },
        { id: 'p-2', name: 'Anthropic', kind: 'anthropic', enabled: false },
      ]),
    },
  };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData<Company[]>(['companies'], [acme, gone, zeta]);
  useAppStore.setState({ companyId: 'acme' });
});

describe('CompanySettings', () => {
  it('saves every general field and renames the workspace at once', async () => {
    renderSettings();
    await screen.findByRole('option', { name: 'Local' });
    type('Workspace name', ' Acme Two ');
    type('Slug', 'acme-two');
    type('Icon', 'A2');
    type('Default provider', '');
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    fireEvent.click(save());

    expect(await screen.findByText('Saved')).toBeVisible();
    expect(companies.update).toHaveBeenCalledWith({
      companyId: 'acme',
      name: 'Acme Two',
      slug: 'acme-two',
      icon: 'A2',
      theme: 'light',
      settings: { theme: 'light', defaultProviderId: null },
    });
    expect(cached()[0]).toMatchObject({
      name: 'Acme Two',
      theme: 'light',
      settings: { theme: 'light', mission: 'Ship' },
    });
    expect(cached()[0]?.settings).not.toHaveProperty('defaultProviderId');

    type('Workspace name', 'Acme Three');
    await waitFor(() => expect(screen.queryByText('Saved')).toBeNull());
  });

  // One that is off or gone stops the work of everybody who follows it.
  it('says which provider is off or gone', async () => {
    renderSettings({ ...acme, settings: { defaultProviderId: 'groq' } });
    await screen.findByRole('option', { name: 'Local' });
    const options = within(screen.getByLabelText('Default provider')).getAllByRole('option');
    expect(options.map(({ textContent }) => textContent)).toEqual([
      'Use the app default',
      'Local',
      'Anthropic (off)',
      'groq (removed)',
    ]);
    expect(screen.getByLabelText('Default provider')).toHaveValue('groq');
  });

  it('puts a taken slug on the slug field', async () => {
    companies.update.mockRejectedValue(new Error('slug "zeta" is already in use'));
    renderSettings();
    type('Slug', 'zeta');
    fireEvent.click(save());
    await waitFor(() =>
      expect(screen.getByLabelText('Slug')).toHaveAccessibleDescription(/already exists/),
    );
  });

  it('archives, then opens the next workspace that is still active', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(companies.archive).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Archive workspace' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(companies.archive).toHaveBeenCalledWith('acme');
    expect(useAppStore.getState().companyId).toBe('zeta');
    expect(cached().map((company) => company.id)).toEqual(['gone', 'zeta']);
  });

  it('deletes only after the exact name is typed', async () => {
    renderSettings();
    fireEvent.click(screen.getByText('Permanently delete this workspace'));
    const remove = screen.getByRole('button', { name: 'Delete workspace', hidden: true });
    type('Type the workspace name to confirm', 'acme');
    expect(remove).toBeDisabled();
    type('Type the workspace name to confirm', 'Acme');
    fireEvent.click(remove);
    await waitFor(() => expect(companies.delete).toHaveBeenCalledWith({ companyId: 'acme' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('shows why removing failed and keeps the workspace open', async () => {
    companies.archive.mockRejectedValue(new Error('A run is still going.'));
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive workspace' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A run is still going.');
    expect(useAppStore.getState().companyId).toBe('acme');
  });

  it('says when no workspace is open', () => {
    renderSettings(null);
    expect(screen.getByText('No workspace selected')).toBeVisible();
  });
});
