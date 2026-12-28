/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Company } from '@team-x/shared-types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkspaceSwitcher } from './workspace-switcher.js';

import { useAppStore } from '@/store/app-store.js';

const company = (id: string, name: string, status = 'running') =>
  ({
    id,
    name,
    slug: id,
    status,
    icon: null,
    theme: 'dark',
    createdAt: 1,
    settings: {},
  }) as Company;

const list = vi.fn();
const onDashboard = vi.fn();

async function renderSwitcher() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WorkspaceSwitcher />
    </QueryClientProvider>,
  );
  const trigger = document.querySelector('[data-workspace-switcher-trigger]') as HTMLButtonElement;
  await waitFor(() => expect(trigger).toBeEnabled());
  return trigger;
}

const openMenu = (trigger: HTMLElement) => fireEvent.keyDown(trigger, { key: 'Enter' });

beforeEach(() => {
  vi.resetAllMocks();
  onDashboard.mockReturnValue(() => undefined);
  (window as unknown as { teamx: unknown }).teamx = {
    companies: { list, listTemplates: vi.fn().mockResolvedValue({ templates: [] }) },
    providers: { list: vi.fn().mockResolvedValue([]) },
    events: { onDashboard },
  };
  useAppStore.setState({ companyId: 'acme' });
});

describe('WorkspaceSwitcher', () => {
  it('names the open workspace and marks it in the list', async () => {
    list.mockResolvedValue([company('acme', 'Acme'), company('zeta', 'Zeta')]);
    const trigger = await renderSwitcher();
    expect(trigger).toHaveTextContent('Acme');
    expect(trigger).toHaveAccessibleName('Workspace switcher. Active: Acme');

    openMenu(trigger);
    expect(screen.getByRole('menuitem', { name: 'Acme' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('menuitem', { name: 'Zeta' })).not.toHaveAttribute('aria-current');
  });

  it('opens the workspace that is picked', async () => {
    list.mockResolvedValue([company('acme', 'Acme'), company('zeta', 'Zeta')]);
    openMenu(await renderSwitcher());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Zeta' }));
    expect(useAppStore.getState().companyId).toBe('zeta');
  });

  it('leaves archived workspaces out', async () => {
    list.mockResolvedValue([company('acme', 'Acme'), company('old', 'Old', 'archived')]);
    openMenu(await renderSwitcher());
    expect(screen.queryByRole('menuitem', { name: 'Old' })).toBeNull();
  });

  it('is disabled while the list loads', () => {
    list.mockReturnValue(new Promise(() => undefined));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WorkspaceSwitcher />
      </QueryClientProvider>,
    );
    expect(document.querySelector('[data-workspace-switcher-trigger]')).toBeDisabled();
  });

  it('says so when the list fails, and retries in place', async () => {
    list.mockRejectedValueOnce(new Error('locked')).mockResolvedValue([company('acme', 'Acme')]);
    const trigger = await renderSwitcher();
    expect(trigger).toHaveTextContent('Workspace unavailable');
    expect(trigger).toHaveAccessibleName(/failed to load/);

    openMenu(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Retry loading workspaces' }));
    await waitFor(() => expect(trigger).toHaveTextContent('Acme'));
  });

  it('says when there is none yet, and offers to create one', async () => {
    list.mockResolvedValue([]);
    openMenu(await renderSwitcher());
    expect(screen.getByRole('menuitem', { name: 'No workspaces yet' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Workspace settings' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Create workspace' }));
    expect(await screen.findByRole('dialog', { name: 'Create workspace' })).toBeInTheDocument();
  });

  it('opens the settings of the open workspace', async () => {
    list.mockResolvedValue([company('acme', 'Acme')]);
    openMenu(await renderSwitcher());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Workspace settings' }));
    expect(await screen.findByRole('dialog', { name: 'Workspace settings' })).toBeInTheDocument();
    expect(screen.getByLabelText('Workspace name')).toHaveValue('Acme');
  });
});
