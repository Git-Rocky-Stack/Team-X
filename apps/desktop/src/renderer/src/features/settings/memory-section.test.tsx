/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { MEMORY_TARGET_TOKEN_BUDGET_OPTIONS } from '@team-x/shared-types';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MemorySection } from './memory-section.js';
import { renderWithBridge } from './test-kit.js';

const getMemory = vi.fn();
const setMemory = vi.fn();

beforeEach(() => {
  getMemory.mockReset().mockResolvedValue({
    defaultTargetTokenBudget: MEMORY_TARGET_TOKEN_BUDGET_OPTIONS[0],
    recentTurnLimit: 12,
    checkpointHistoryLimit: 6,
  });
  setMemory.mockReset().mockResolvedValue(undefined);
});

const renderSection = () =>
  renderWithBridge(<MemorySection />, { settings: { getMemory, setMemory } });

describe('MemorySection', () => {
  it('offers every context size, and saves the one chosen', async () => {
    renderSection();
    const size = await screen.findByLabelText('Context for every agent turn');
    expect(within(size).getAllByRole('option')).toHaveLength(
      MEMORY_TARGET_TOKEN_BUDGET_OPTIONS.length,
    );
    const largest = MEMORY_TARGET_TOKEN_BUDGET_OPTIONS.at(-1);
    fireEvent.change(size, { target: { value: String(largest) } });
    await waitFor(() =>
      expect(setMemory).toHaveBeenCalledWith({ defaultTargetTokenBudget: largest }),
    );
  });

  it.each([
    ['Recent messages kept whole', 'recentTurnLimit'],
    ['Checkpoints listed', 'checkpointHistoryLimit'],
  ])('saves %s', async (label, key) => {
    const user = userEvent.setup();
    renderSection();
    const field = await screen.findByLabelText(label);
    await user.clear(field);
    await user.type(field, '9{Enter}');
    await waitFor(() => expect(setMemory).toHaveBeenCalledWith({ [key]: 9 }));
  });

  // Both the size and the message count feed each agent turn as it starts;
  // the copy once called them preview-only.
  it('says the size counts from the next agent turn', async () => {
    renderSection();
    expect(await screen.findByText(/from the next turn on/)).toBeVisible();
  });

  it('puts the saved number back and says why when saving fails', async () => {
    setMemory.mockRejectedValue(new Error('The database is locked.'));
    const user = userEvent.setup();
    renderSection();
    const field = await screen.findByLabelText('Checkpoints listed');
    await user.clear(field);
    await user.type(field, '9{Enter}');
    expect(await screen.findByText(/the database is locked/i)).toBeVisible();
    expect(field).toHaveValue(6);
  });

  it('says so when the settings could not be loaded, instead of loading forever', async () => {
    getMemory.mockRejectedValue(new Error('no such table'));
    renderSection();
    expect(await screen.findByText('Settings could not be loaded')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
  });
});
