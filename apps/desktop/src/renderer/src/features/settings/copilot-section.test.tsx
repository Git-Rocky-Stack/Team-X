/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import {
  COPILOT_CATEGORIES,
  COPILOT_CATEGORY_WEIGHT_CLAMP,
  type CopilotCategory,
} from '@team-x/shared-types';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CopilotSidebar } from '../copilot/copilot-sidebar.js';

import { CopilotSection } from './copilot-section.js';
import { renderWithBridge } from './test-kit.js';

import { useAppStore } from '@/store/app-store.js';

let categories: CopilotCategory[];
let weights: Record<CopilotCategory, number>;
const setCopilot = vi.fn();
const setCopilotWeights = vi.fn();

beforeEach(() => {
  categories = [...COPILOT_CATEGORIES];
  weights = Object.fromEntries(
    COPILOT_CATEGORIES.map((category) => [category, 1]),
  ) as typeof weights;
  setCopilot.mockReset().mockImplementation(async (request: { categories?: CopilotCategory[] }) => {
    categories = request.categories ?? categories;
  });
  setCopilotWeights
    .mockReset()
    .mockImplementation(async (request: { weights: Partial<typeof weights> }) => {
      weights = { ...weights, ...request.weights };
    });
  useAppStore.setState({ companyId: 'co-1' });
});

const settings = () => ({
  getCopilot: async () => ({ enabled: true, intervalMinutes: 5, categories }),
  setCopilot,
  getCopilotWeights: async () => ({ companyId: 'co-1', weights }),
  setCopilotWeights,
});

const renderSection = () => renderWithBridge(<CopilotSection />, { settings: settings() });

const row = (category: CopilotCategory) =>
  within(
    document.querySelector<HTMLElement>(
      `[data-copilot-weight-category="${category}"]`,
    ) as HTMLElement,
  );

describe('Copilot topics', () => {
  it('has one fader and one switch for each category', async () => {
    renderSection();
    expect(await screen.findAllByRole('slider')).toHaveLength(COPILOT_CATEGORIES.length);
    for (const category of COPILOT_CATEGORIES) {
      const fader = row(category).getByRole('slider');
      expect(fader).toHaveAttribute('min', String(COPILOT_CATEGORY_WEIGHT_CLAMP.min));
      expect(fader).toHaveAttribute('max', String(COPILOT_CATEGORY_WEIGHT_CLAMP.max));
      expect(fader).toHaveAttribute('step', '0.1');
      expect(row(category).getByRole('switch')).toBeChecked();
      expect(row(category).getByText('1.0x')).toBeVisible();
    }
  });

  it('saves only the topic that moved, once it is let go', async () => {
    renderSection();
    await screen.findAllByRole('slider');
    const fader = row('cost').getByRole('slider');
    fireEvent.change(fader, { target: { value: '1.4' } });
    fireEvent.change(fader, { target: { value: '1.6' } });
    expect(row('cost').getByText('1.6x')).toBeVisible();
    expect(setCopilotWeights).not.toHaveBeenCalled();
    fireEvent.pointerUp(fader);
    await waitFor(() => expect(setCopilotWeights).toHaveBeenCalledTimes(1));
    expect(setCopilotWeights).toHaveBeenCalledWith({ companyId: 'co-1', weights: { cost: 1.6 } });
  });

  it('puts a fader back and says why when saving fails', async () => {
    setCopilotWeights.mockRejectedValue(new Error('The database is locked.'));
    renderSection();
    await screen.findAllByRole('slider');
    const fader = row('cost').getByRole('slider');
    fireEvent.change(fader, { target: { value: '1.6' } });
    fireEvent.pointerUp(fader);
    expect(await screen.findByText(/the database is locked/i)).toBeVisible();
    expect(row('cost').getByText('1.0x')).toBeVisible();
  });

  it('stops watching a topic and rests its fader', async () => {
    renderSection();
    await screen.findAllByRole('slider');
    fireEvent.click(screen.getByRole('switch', { name: 'Watch cost' }));
    await waitFor(() =>
      expect(setCopilot).toHaveBeenCalledWith({
        companyId: 'co-1',
        categories: COPILOT_CATEGORIES.filter((category) => category !== 'cost'),
      }),
    );
    await waitFor(() => expect(row('cost').getByRole('slider')).toBeDisabled());
  });

  // Nothing selected means everything to the main process; the switches must
  // show that rather than sit dark while Copilot watches it all.
  it('switches every topic back on with the last one', async () => {
    categories = ['cost'];
    renderSection();
    await screen.findAllByRole('slider');
    fireEvent.click(screen.getByRole('switch', { name: 'Watch cost' }));
    await waitFor(() =>
      expect(setCopilot).toHaveBeenCalledWith({
        companyId: 'co-1',
        categories: [...COPILOT_CATEGORIES],
      }),
    );
  });

  it('asks for a workspace first', () => {
    useAppStore.setState({ companyId: null });
    renderSection();
    expect(screen.getByText(/select a workspace/i)).toBeVisible();
  });
});

describe('a weight suggested by the Copilot drawer', () => {
  it('is dropped by Keep current without changing the setting', async () => {
    useAppStore.setState({ copilotSidebarOpen: true });
    renderWithBridge(<CopilotSidebar />, {
      settings: settings(),
      copilot: {
        insights: async () => ({
          insights: [
            {
              id: 'ins-1',
              companyId: 'co-1',
              severity: 'warning',
              category: 'cost',
              title: 'Spend is climbing',
              detail: 'Spend doubled since Monday.',
              createdAt: 1,
            },
          ],
          nextCursor: null,
        }),
        dismiss: async () => ({ feedbackSuggestion: { category: 'cost', suggestedWeight: 0.5 } }),
      },
      command: { execute: vi.fn() },
      events: { onDashboard: () => () => undefined },
    });
    fireEvent.click(await screen.findByRole('button', { name: /dismiss insight/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep current' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Keep current' })).toBeNull());
    expect(setCopilotWeights).not.toHaveBeenCalled();
  });
});
