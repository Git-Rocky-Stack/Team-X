/**
 * PrivacySection — behaviour specs.
 *
 * Rendered for real against a stubbed preload bridge. The thing worth
 * protecting is the consequence readout: under a restrictive tier the
 * operator must SEE which configured providers the tier refuses — before a
 * run fails on one — and must see an explicit all-clear when it refuses
 * none, never an empty gap that reads the same as "still loading".
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  SettingsGetPrivacyResponse,
  SettingsGetRagConfigResponse,
} from '@team-x/shared-types';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PrivacySection } from './privacy-section.js';
import { RagSection } from './rag-section.js';

function makePrivacy(
  overrides: Partial<SettingsGetPrivacyResponse> = {},
): SettingsGetPrivacyResponse {
  return {
    maxTier: 'local',
    availableProviders: [
      {
        id: 'ollama-local',
        name: 'Ollama (Local)',
        kind: 'ollama',
        privacyTier: 'local',
        allowed: true,
      },
      {
        id: 'anthropic',
        name: 'Anthropic',
        kind: 'anthropic',
        privacyTier: 'proprietary-cloud',
        allowed: false,
      },
    ],
    blockedProviders: [
      { id: 'anthropic', name: 'Anthropic', kind: 'anthropic', privacyTier: 'proprietary-cloud' },
      { id: 'groq', name: 'Groq', kind: 'groq', privacyTier: 'open-source-cloud' },
    ],
    blockedModels: [],
    retrievalEmbeddingProviderId: null,
    ...overrides,
  };
}

const CLOUD_DEFAULT = {
  providerId: 'ollama-local',
  providerName: 'Ollama (Local)',
  model: 'gpt-oss:120b-cloud',
  use: 'default',
  reason: 'cloud',
} as const;

let getPrivacy: ReturnType<typeof vi.fn>;
let client: QueryClient;

function Harness({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderSection() {
  return render(
    <Harness>
      <PrivacySection />
    </Harness>,
  );
}

/** The consequence well — scoped so the availability list's rows don't match. */
async function blockedWell(container: HTMLElement): Promise<HTMLElement> {
  let well: HTMLElement | null = null;
  await waitFor(() => {
    well = container.querySelector<HTMLElement>('[data-privacy-blocked]');
    expect(well).not.toBeNull();
  });
  return well as unknown as HTMLElement;
}

beforeEach(() => {
  getPrivacy = vi.fn().mockResolvedValue(makePrivacy());
  (window as unknown as { teamx: unknown }).teamx = {
    settings: { getPrivacy, setPrivacy: vi.fn().mockResolvedValue(undefined) },
  };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

describe('PrivacySection — blocked-provider readout', () => {
  it('lists every configured provider the current tier refuses, with its tier', async () => {
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(within(well).getByText('Anthropic')).toBeVisible();
    expect(within(well).getByText('Proprietary Cloud')).toBeVisible();
    expect(within(well).getByText('Groq')).toBeVisible();
    expect(within(well).getByText('Open-Source Cloud')).toBeVisible();
  });

  it('marks each refused provider with a Blocked lamp, not an icon', async () => {
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(within(well).getAllByText('Blocked')).toHaveLength(2);
  });

  it('spells out what happens to runs on a refused provider', async () => {
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(
      within(well).getByText(/Employees on these providers will refuse to run under Local Only/),
    ).toBeVisible();
  });

  it('says what happens to retrieval when the tier refuses its embedding provider', async () => {
    getPrivacy.mockResolvedValue(makePrivacy({ retrievalEmbeddingProviderId: 'groq' }));
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(
      within(well).getByText(/Retrieval embeds through Groq: chats keep ticket, goal, project/),
    ).toBeVisible();
    expect(within(well).getByText('Retrieval')).toBeVisible();
  });

  it('says nothing about retrieval when its embedding provider is allowed', async () => {
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(within(well).queryByText(/Retrieval embeds through/)).toBeNull();
  });

  it('shows an explicit all-clear when the tier refuses nothing', async () => {
    getPrivacy.mockResolvedValue(
      makePrivacy({ maxTier: 'proprietary-cloud', blockedProviders: [] }),
    );
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(within(well).getByText('No configured provider is blocked at this tier.')).toBeVisible();
    expect(within(well).getByText('Clear')).toBeVisible();
    expect(within(well).queryByText('Blocked')).toBeNull();
  });

  it('does not say all clear when a provider runs a cloud model by default', async () => {
    getPrivacy.mockResolvedValue(
      makePrivacy({ blockedProviders: [], blockedModels: [CLOUD_DEFAULT] }),
    );
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(within(well).getByText('gpt-oss:120b-cloud')).toBeVisible();
    expect(within(well).getByText('Default of Ollama (Local)')).toBeVisible();
    expect(within(well).getByText('Blocked')).toBeVisible();
    expect(
      within(well).getByText(/run on Ollama's servers, and Local Only blocks them/),
    ).toBeVisible();
    expect(within(well).queryByText('Clear')).toBeNull();
    expect(within(well).queryByText(/Employees on these providers/)).toBeNull();
  });

  it('says that it cannot read an address, and nothing of cloud models', async () => {
    const unreadable = { ...CLOUD_DEFAULT, model: 'llama3.1:8b', reason: 'address' } as const;
    getPrivacy.mockResolvedValue(
      makePrivacy({ blockedProviders: [], blockedModels: [unreadable] }),
    );
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(
      within(well).getByText(
        'Team-X cannot read the address of Ollama (Local), so it cannot tell where its models run, and Local Only blocks them. Add the provider again as OpenAI-compatible, with the tier Local and an address that starts with http:// or https://. Then switch it on, and choose it wherever this one was chosen. For Ollama, any text will do as the API key.',
      ),
    ).toBeVisible();
    expect(within(well).queryByText(/Ollama's servers/)).toBeNull();
  });

  it('says what happens to retrieval when the tier refuses its model', async () => {
    getPrivacy.mockResolvedValue(
      makePrivacy({
        blockedProviders: [],
        blockedModels: [{ ...CLOUD_DEFAULT, model: 'qwen3-embedding:cloud', use: 'retrieval' }],
        retrievalEmbeddingProviderId: 'ollama-local',
      }),
    );
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(within(well).getByText(/Retrieval embeds through Ollama \(Local\)/)).toBeVisible();
    expect(
      within(well).getByText(
        /Choose an allowed embedding model under Providers and restart Team-X, or raise the tier\. Then rebuild the index\.$/,
      ),
    ).toBeVisible();
    expect(within(well).getByText('Retrieval')).toBeVisible();
  });

  it('does not advise a higher tier when retrieval has an address that cannot be read', async () => {
    const unreadable = { model: 'nomic-embed-text', use: 'retrieval', reason: 'address' } as const;
    getPrivacy.mockResolvedValue(
      makePrivacy({
        blockedProviders: [],
        blockedModels: [{ ...CLOUD_DEFAULT, ...unreadable }],
        retrievalEmbeddingProviderId: 'ollama-local',
      }),
    );
    const { container } = renderSection();
    const well = await blockedWell(container);

    expect(
      within(well).getByText(
        /Once you have added the provider again and switched it on, choose it as the embedding provider under Providers, restart Team-X, and rebuild the index\.$/,
      ),
    ).toBeVisible();
    expect(within(well).queryByText(/raise the tier/)).toBeNull();
  });

  it('is read again after the model of the search index has changed', async () => {
    const config: SettingsGetRagConfigResponse = {
      ragEnabled: true,
      ragTopK: 5,
      ragThreshold: 0.7,
      ragMaxTokens: 2000,
      embeddingProvider: 'ollama-local',
      embeddingModel: 'nomic-embed-text',
      embeddingDimension: 768,
    };
    const settings = {
      getPrivacy,
      getRagConfig: async () => config,
      setRagConfig: vi.fn(async () => undefined),
    };
    Object.assign(window, { teamx: { settings, providers: { list: async () => [] } } });
    render(
      <Harness>
        <PrivacySection />
        <RagSection />
      </Harness>,
    );
    const model = await screen.findByLabelText('Embedding model');
    await waitFor(() => expect(getPrivacy).toHaveBeenCalledTimes(1));
    fireEvent.change(model, { target: { value: 'qwen3-embedding:cloud' } });
    fireEvent.blur(model);

    await waitFor(() => expect(settings.setRagConfig).toHaveBeenCalled());
    await waitFor(() => expect(getPrivacy).toHaveBeenCalledTimes(2));
  });

  it('says what a lower tier cannot stop', async () => {
    renderSection();
    expect(
      await screen.findByText(
        'A lower tier stops the next request, but cannot call back one already sent or an external runtime already running.',
      ),
    ).toBeVisible();
  });

  it('does not promise that nothing leaves the machine', async () => {
    renderSection();

    expect(await screen.findByText(/Ollama's cloud models are blocked/)).toBeVisible();
    expect(screen.queryByText(/nothing leaves/i)).toBeNull();
  });

  it('keeps the per-provider availability list', async () => {
    renderSection();

    await waitFor(() => expect(screen.getByText('Ollama (Local)')).toBeVisible());
    expect(screen.getByText('Allowed')).toBeVisible();
  });
});

it('has Search index ask again whether the limit is in its way', async () => {
  client.setQueryData(['rag-stats', 'c1'], { problem: null });
  renderSection();
  fireEvent.click(await screen.findByRole('radio', { name: /^All Providers/ }));
  await waitFor(() => expect(client.getQueryState(['rag-stats', 'c1'])?.isInvalidated).toBe(true));
});
