/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BackupSection } from './backup-section.js';
import { renderWithBridge } from './test-kit.js';

const makeBackup = (index: number) => ({
  path: `D:/backups/b${index}`,
  filename: `backup-${index}`,
  createdAt: `2026-10-0${index}T08:00:00.000Z`,
  sizeBytes: 1_258_291,
  manifest: { fileCount: index, companyCount: 0 },
});

let backups: ReturnType<typeof makeBackup>[];
const backup = { list: vi.fn(), create: vi.fn(), restore: vi.fn(), delete: vi.fn() };

beforeEach(() => {
  backups = [makeBackup(1)];
  for (const method of Object.values(backup)) method.mockReset().mockResolvedValue(undefined);
  backup.list.mockImplementation(async () => backups);
});

const renderSection = () => renderWithBridge(<BackupSection />, { backup });

describe('BackupSection', () => {
  it('makes a backup, says so, and lists it', async () => {
    backups = [];
    backup.create.mockImplementation(async () => {
      backups = [makeBackup(1)];
    });
    renderSection();
    expect(await screen.findByText('No backups yet')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Create backup' }));
    expect(await screen.findByText('Backup made')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Restore' })).toBeVisible();
  });

  it.each([
    ['Restore', 'Replace and restart', backup.restore],
    ['Delete', 'Delete backup', backup.delete],
  ])('%s waits for a second press that spells out the consequence', async (first, second, call) => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: first }));
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: second }));
    await waitFor(() => expect(call).toHaveBeenCalledWith({ backupPath: 'D:/backups/b1' }));
  });

  it('asks for a restart after a restore', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace and restart' }));
    expect(await screen.findByText('Restarting Team-X to put the backup in place.')).toBeVisible();
  });

  it('says why a restore failed, and does not claim it worked', async () => {
    backup.restore.mockRejectedValue(new Error('manifest.json is missing'));
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace and restart' }));
    expect(await screen.findByText(/manifest\.json is missing/i)).toBeVisible();
    expect(screen.queryByText(/backup restored/i)).toBeNull();
  });

  // The manifest counts vault folders as workspaces, so a workspace without
  // files reads as none. Only the file count is shown.
  it('shows the vault files of each backup, and all backups on request', async () => {
    backups = [1, 2, 3, 4, 5, 6, 7].map(makeBackup);
    renderSection();
    const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
    await screen.findByRole('table');
    expect(rows()).toHaveLength(5);
    expect(within(rows()[1] as HTMLElement).getByText('2')).toBeVisible();
    expect(screen.queryByText(/0 workspaces/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(rows()).toHaveLength(7);
  });
});
