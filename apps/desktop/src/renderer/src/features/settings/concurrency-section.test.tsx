/**
 * Caps are stored for every kind of provider ever known. A row for a kind that
 * is no longer configured made a deleted provider look alive, so only the
 * configured kinds are listed.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConcurrencySection } from './concurrency-section.js';
import { RuntimeSection } from './runtime-section.js';
import { renderWithBridge } from './test-kit.js';

const provider = (id: string, kind: string) => ({ id, kind, name: id, enabled: true });

let limits: { orchestratorSlots: number; providerCaps: Record<string, number> };
const setConcurrency = vi.fn();
const setRuntime = vi.fn();

beforeEach(() => {
  limits = { orchestratorSlots: 4, providerCaps: { ollama: 1, anthropic: 5, 'custom-openai': 3 } };
  setConcurrency.mockReset().mockImplementation(async (request: Partial<typeof limits>) => {
    limits = {
      orchestratorSlots: request.orchestratorSlots ?? limits.orchestratorSlots,
      providerCaps: { ...limits.providerCaps, ...request.providerCaps },
    };
  });
  setRuntime.mockReset().mockImplementation(async () => {
    limits = { ...limits, orchestratorSlots: 2 };
  });
});

const bridge = () => ({
  settings: {
    getConcurrency: async () => limits,
    setConcurrency,
    getRuntime: async () => ({
      strategy: 'auto',
      effectiveSlots: limits.orchestratorSlots,
      reason: '',
      hardwareProfile: { cpuCores: 8, totalRamGb: 32, gpuDetected: false },
    }),
    setRuntime,
  },
  providers: {
    list: async () => [
      provider('a', 'ollama'),
      provider('b', 'anthropic'),
      provider('c', 'anthropic'),
    ],
  },
});

describe('ConcurrencySection', () => {
  it('lists a cap for each configured kind of provider and no other', async () => {
    const { container } = renderWithBridge(<ConcurrencySection />, bridge());
    await waitFor(() =>
      expect(container.querySelectorAll('[id^="provider-cap-"]')).toHaveLength(2),
    );
    expect(screen.getByLabelText('Anthropic requests at once')).toHaveValue(5);
    expect(screen.getByLabelText('Ollama requests at once')).toHaveValue(1);
    expect(container.querySelector('#provider-cap-custom-openai')).toBeNull();
  });

  it('says when one cap is shared by several providers of a kind', async () => {
    renderWithBridge(<ConcurrencySection />, bridge());
    expect(await screen.findByText('Shared by 2 providers of this type.')).toBeVisible();
  });

  it('saves a typed cap for its own kind, and the job limit on its own', async () => {
    const user = userEvent.setup();
    renderWithBridge(<ConcurrencySection />, bridge());
    const cap = await screen.findByLabelText('Anthropic requests at once');
    await user.clear(cap);
    await user.type(cap, '7{Enter}');
    await waitFor(() =>
      expect(setConcurrency).toHaveBeenCalledWith({ providerCaps: { anthropic: 7 } }),
    );
    const slots = screen.getByLabelText('Jobs at once');
    await user.clear(slots);
    await user.type(slots, '6{Enter}');
    await waitFor(() => expect(setConcurrency).toHaveBeenLastCalledWith({ orchestratorSlots: 6 }));
    expect(await screen.findByText('Saved')).toBeVisible();
  });
});

describe('RuntimeSection beside the limits', () => {
  it('shows the new job limit after a strategy that changes it', async () => {
    renderWithBridge(
      <>
        <RuntimeSection />
        <ConcurrencySection />
      </>,
      bridge(),
    );
    expect(await screen.findByLabelText('Jobs at once')).toHaveValue(4);
    await userEvent.setup().click(await screen.findByRole('radio', { name: 'Lean' }));
    expect(setRuntime).toHaveBeenCalledWith({ strategy: 'lean' });
    await waitFor(() => expect(screen.getByLabelText('Jobs at once')).toHaveValue(2));
  });
});
