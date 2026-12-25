/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Company } from '@team-x/shared-types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CreateCompanyDialog } from './create-company-dialog.js';

import { useAppStore } from '@/store/app-store.js';

const companies = {
  create: vi.fn(),
  listTemplates: vi.fn(),
  previewImportPackage: vi.fn(),
  importPackage: vi.fn(),
};
const onOpenChange = vi.fn();
let client: QueryClient;

const template = {
  packagePath: '/templates/studio.json',
  company: { name: 'Studio', icon: null, theme: 'light', settings: { theme: 'light' } },
  employeeCount: 4,
  runtimeProfileCount: 1,
  routineCount: 0,
  extensionCount: 2,
};

function renderDialog() {
  render(
    <QueryClientProvider client={client}>
      <CreateCompanyDialog open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
}

const nameField = () => screen.getByLabelText('Workspace name');
const slugField = () => screen.getByLabelText('Slug');
const submit = () => screen.getByRole('button', { name: 'Create workspace' });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  companies.listTemplates.mockResolvedValue({ templates: [] });
  (window as unknown as { teamx: unknown }).teamx = { companies };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  useAppStore.setState({ companyId: 'before' });
});

describe('CreateCompanyDialog', () => {
  it('creates a workspace, lists it, opens it and closes', async () => {
    companies.create.mockResolvedValue({ companyId: 'co-new' });
    client.setQueryData<Company[]>(['companies'], []);
    renderDialog();
    expect(submit()).toBeDisabled();
    type(nameField(), '  Dynasty X  ');
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    fireEvent.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(companies.create.mock.calls[0]?.[0]).toEqual({
      name: 'Dynasty X',
      slug: 'dynasty-x',
      theme: 'light',
    });
    expect(client.getQueryData<Company[]>(['companies'])).toMatchObject([
      { id: 'co-new', name: 'Dynasty X', slug: 'dynasty-x', theme: 'light' },
    ]);
    expect(useAppStore.getState().companyId).toBe('co-new');
  });

  it('suggests the slug from the name until the slug is typed', () => {
    renderDialog();
    type(nameField(), 'Dynasty X');
    expect(slugField()).toHaveValue('dynasty-x');
    type(slugField(), 'mine');
    type(nameField(), 'Something else');
    expect(slugField()).toHaveValue('mine');
  });

  it('points at the field that is wrong instead of submitting', () => {
    renderDialog();
    type(nameField(), 'Dynasty X');
    type(slugField(), 'Not A Slug');
    fireEvent.click(submit());
    expect(slugField()).toBeInvalid();
    expect(slugField()).toHaveAccessibleDescription(/lowercase letters, digits or hyphens/);
    expect(nameField()).toBeValid();
    expect(companies.create).not.toHaveBeenCalled();
  });

  it('puts a taken slug on the slug field', async () => {
    companies.create.mockRejectedValue(new Error('slug "dynasty-x" is already in use'));
    renderDialog();
    type(nameField(), 'Dynasty X');
    fireEvent.click(submit());
    await waitFor(() =>
      expect(slugField()).toHaveAccessibleDescription('A workspace with this slug already exists.'),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows any other failure above the buttons and stays open', async () => {
    companies.create.mockRejectedValue(new Error('The database is locked.'));
    renderDialog();
    type(nameField(), 'Dynasty X');
    fireEvent.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('submits once however often it is pressed', async () => {
    companies.create.mockReturnValue(new Promise(() => undefined));
    renderDialog();
    type(nameField(), 'Dynasty X');
    fireEvent.click(submit());
    const pending = await screen.findByRole('button', { name: 'Creating…' });
    expect(pending).toBeDisabled();
    fireEvent.submit(pending.closest('form') as HTMLFormElement);
    expect(companies.create).toHaveBeenCalledTimes(1);
  });

  it('creates from a template with its suggested name, slug and finish', async () => {
    companies.listTemplates.mockResolvedValue({ templates: [template] });
    companies.previewImportPackage.mockResolvedValue({
      suggestedCompanyName: 'Studio copy',
      suggestedSlug: 'studio-copy',
      warnings: ['One secret has to be entered again.'],
    });
    companies.importPackage.mockResolvedValue({
      companyId: 'co-tpl',
      manifest: { workspaceOriginId: 'w-1', companyOriginId: 'c-1' },
    });
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: 'From a template' }));
    expect(screen.queryByRole('radio', { name: 'Light' })).toBeNull();
    await waitFor(() => expect(nameField()).toHaveValue('Studio copy'));
    expect(slugField()).toHaveValue('studio-copy');
    expect(screen.getByText('One secret has to be entered again.')).toBeVisible();
    fireEvent.click(submit());
    await waitFor(() => expect(useAppStore.getState().companyId).toBe('co-tpl'));
    expect(companies.importPackage.mock.calls[0]?.[0]).toEqual({
      packagePath: '/templates/studio.json',
      name: 'Studio copy',
      slug: 'studio-copy',
    });
  });

  it('cannot create from a template when there is none', async () => {
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: 'From a template' }));
    expect(await screen.findByText(/save a workspace as a template/)).toBeVisible();
    type(nameField(), 'Dynasty X');
    expect(submit()).toBeDisabled();
  });
});
