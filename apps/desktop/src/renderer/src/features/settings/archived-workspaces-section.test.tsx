/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Company } from '@team-x/shared-types';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ArchivedWorkspacesSection } from './archived-workspaces-section.js';

import { company, installBridge, renderView } from '@/test/harness';

const list = vi.fn<() => Promise<Company[]>>();
const restore = vi.fn<(companyId: string) => Promise<void>>();

const open = company({ id: 'co-1', name: 'Northwind' });
const shelved = company({ id: 'co-2', name: 'Contoso', status: 'archived' });
const shelvedToo = company({ id: 'co-3', name: 'Fabrikam', status: 'archived' });

beforeEach(() => {
  list.mockReset().mockResolvedValue([open, shelved, shelvedToo]);
  restore.mockReset().mockResolvedValue(undefined);
  installBridge({ companies: { list, restore } });
});

const restoreKey = (name: string) => screen.findByRole('button', { name: `Restore ${name}` });

describe('Archived workspaces', () => {
  it('lists archived workspaces only', async () => {
    renderView(<ArchivedWorkspacesSection />);
    expect(await screen.findByRole('heading', { name: 'Archived workspaces' })).toBeVisible();
    expect(screen.getByText('Contoso')).toBeVisible();
    expect(screen.getByText('Fabrikam')).toBeVisible();
    expect(screen.queryByText('Northwind')).toBeNull();
  });

  it('is not there when nothing is archived', async () => {
    list.mockResolvedValue([open]);
    const { container } = renderView(<ArchivedWorkspacesSection />);
    await waitFor(() => expect(list).toHaveResolved());
    expect(container).toBeEmptyDOMElement();
  });

  it('restores one and takes its row away', async () => {
    renderView(<ArchivedWorkspacesSection />);
    const key = await restoreKey('Contoso');
    list.mockResolvedValue([open, { ...shelved, status: 'running' }, shelvedToo]);
    await userEvent.click(key);
    expect(restore).toHaveBeenCalledExactlyOnceWith('co-2');
    await waitFor(() => expect(screen.queryByText('Contoso')).toBeNull());
    expect(screen.getByText('Fabrikam')).toBeVisible();
  });

  it('holds the key of the one being restored, and no other', async () => {
    restore.mockReturnValue(new Promise(() => undefined));
    renderView(<ArchivedWorkspacesSection />);
    const key = await restoreKey('Contoso');
    await userEvent.click(key);
    expect(key).toBeDisabled();
    expect(key).toHaveTextContent('Restoring…');
    expect(await restoreKey('Fabrikam')).toBeEnabled();
  });

  it('says beside the workspace why it could not be restored, and lets you try again', async () => {
    restore.mockRejectedValue(new Error('[ipc] companies.restore: the database is locked.'));
    renderView(<ArchivedWorkspacesSection />);
    const key = await restoreKey('Contoso');
    await userEvent.click(key);
    const row = key.closest<HTMLElement>('[data-archived-workspace]');
    expect(await within(row as HTMLElement).findByRole('alert')).toHaveTextContent(
      'The database is locked.',
    );
    expect(key).toBeEnabled();
  });
});
