/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithBridge } from './test-kit.js';
import { UpdaterSection } from './updater-section.js';

const check = vi.fn();
const install = vi.fn();

beforeEach(() => {
  check.mockReset().mockResolvedValue({ status: 'available', version: '2.0.0' });
  install.mockReset().mockResolvedValue({ initiated: true });
});

const renderSection = () => renderWithBridge(<UpdaterSection />, { updater: { check, install } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('UpdaterSection', () => {
  it('contacts nobody until the button is pressed', async () => {
    renderSection();
    expect(screen.getByText('Team-X only looks when you press this button.')).toBeVisible();
    expect(check).not.toHaveBeenCalled();
    press('Check for updates');
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  });

  it('says when there is nothing newer', async () => {
    check.mockResolvedValue({ status: 'not-available' });
    renderSection();
    press('Check for updates');
    expect(await screen.findByText('Up to date')).toBeVisible();
  });

  it('shows the notes as text, not as the HTML GitHub sends', async () => {
    check.mockResolvedValue({
      status: 'available',
      version: '2.0.0',
      releaseNotes: '<h2>Fixed</h2>\n<ul>\n<li><strong>Keys</strong> are saved.</li>\n</ul>',
    });
    renderSection();
    press('Check for updates');
    const notes = await screen.findByText(/Keys are saved/);
    expect(notes.textContent).toBe('Fixed\n\n- Keys are saved.');
  });

  it('installs the version it found, and stays put while restarting', async () => {
    renderSection();
    press('Check for updates');
    expect(await screen.findByText('Version 2.0.0 is available')).toBeVisible();
    press('Install and restart');
    expect(await screen.findByRole('button', { name: 'Restarting…' })).toBeDisabled();
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('opens the download page where Team-X cannot install the version by itself', async () => {
    const page = 'https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v2.0.0';
    const byHand = { page, steps: 'Download the disk image for this Mac.' };
    const releaseDate = '2025-12-01T12:00:00.000Z';
    check.mockResolvedValue({ status: 'available', version: '2.0.0', releaseDate, byHand });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderSection();
    press('Check for updates');
    expect(await screen.findByText('Version 2.0.0 is available')).toBeVisible();
    expect(
      screen.getByText(/^Released .*2025\. Download the disk image for this Mac\.$/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Install and restart' })).toBeNull();

    press('Open the download page');
    expect(open.mock.calls).toEqual([[page, '_blank', 'noopener']]);
    expect(install).not.toHaveBeenCalled();
  });

  it('offers no download page where Team-X installs the version by itself', async () => {
    renderSection();
    press('Check for updates');
    expect(await screen.findByRole('button', { name: 'Install and restart' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Open the download page' })).toBeNull();
  });

  it.each([
    ['the check fails', () => check.mockResolvedValue({ status: 'error', error: 'No network.' })],
    ['the check throws', () => check.mockRejectedValue(new Error('No network.'))],
  ])('says why when %s', async (_case, arrange) => {
    arrange();
    renderSection();
    press('Check for updates');
    expect(await screen.findByText(/no network/i)).toBeVisible();
  });

  it('says why an update was not installed', async () => {
    install.mockResolvedValue({ initiated: false, error: 'The download is damaged.' });
    renderSection();
    press('Check for updates');
    await screen.findByText('Version 2.0.0 is available');
    press('Install and restart');
    expect(await screen.findByText(/the download is damaged/i)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Install and restart' })).toBeEnabled();
  });
});
