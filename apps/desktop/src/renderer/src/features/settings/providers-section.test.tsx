/**
 * Providers: adding one, switching it, its key or model, checking and removing it.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import {
  type PrivacyTier,
  type ProviderConfig,
  canBeLocal,
  providerPrivacyTier,
} from '@team-x/shared-types';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useRagStats } from '../../hooks/use-rag.js';

import { PROVIDER_KINDS } from './provider-kinds.js';
import { ProvidersSection } from './providers-section.js';
import { renderWithBridge } from './test-kit.js';

let providers: ProviderConfig[];
let maxTier: PrivacyTier;
const settings = { getPrivacy: vi.fn(async () => ({ maxTier })) };
const bridge = {
  list: vi.fn(),
  add: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  testConnection: vi.fn(),
  listModels: vi.fn(),
};

beforeEach(() => {
  maxTier = 'proprietary-cloud';
  settings.getPrivacy.mockClear();
  providers = [
    {
      id: 'ollama-local',
      name: 'Ollama (Local)',
      kind: 'ollama',
      privacyTier: 'local',
      enabled: true,
      baseUrl: 'http://localhost:11434/api',
      defaultModel: 'llama3.1:8b',
    },
    {
      id: 'anthropic',
      name: 'Anthropic',
      kind: 'anthropic',
      privacyTier: 'proprietary-cloud',
      enabled: false,
    },
  ] as ProviderConfig[];
  for (const method of Object.values(bridge)) method.mockReset().mockResolvedValue(undefined);
  bridge.list.mockImplementation(async () => providers);
  bridge.listModels.mockResolvedValue({ status: 'ok', models: ['llama3.1:8b', 'qwen3:4b'] });
});

function renderSection() {
  return renderWithBridge(<ProvidersSection />, { providers: bridge, settings });
}

async function openRow(name: string) {
  renderSection();
  const configure = await screen.findByRole('button', { name: `Configure ${name}` });
  fireEvent.click(configure);
  const row = configure.closest<HTMLElement>('[data-provider-row]');
  if (!row) throw new Error(`no row for ${name}`);
  return within(row);
}

describe('a provider row', () => {
  it('switches the provider, and says why when that fails', async () => {
    bridge.update.mockRejectedValue(new Error('The database is locked.'));
    renderSection();
    const toggle = await screen.findByRole('switch', { name: 'Enable Anthropic' });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(bridge.update).toHaveBeenCalledWith({ providerId: 'anthropic', enabled: true }),
    );
    expect(await screen.findByText(/the database is locked/i)).toBeVisible();
    expect(toggle).not.toBeChecked();
  });

  it('stores a key, masked, and forgets it on screen', async () => {
    const row = await openRow('Anthropic');
    const field = row.getByLabelText('API key');
    expect(field).toHaveAttribute('type', 'password');
    fireEvent.change(field, { target: { value: ' sk-test ' } });
    fireEvent.click(row.getByRole('button', { name: 'Save key' }));
    await waitFor(() =>
      expect(bridge.update).toHaveBeenCalledWith({ providerId: 'anthropic', apiKey: 'sk-test' }),
    );
    await waitFor(() => expect(field).toHaveValue(''));
    expect(row.getByText('Saved in your system keychain.')).toBeVisible();
  });

  it('reports a connection, and what answered', async () => {
    bridge.testConnection.mockResolvedValue({ ok: true, detail: 'claude-haiku-5-5 answered' });
    const row = await openRow('Anthropic');
    fireEvent.click(row.getByRole('button', { name: 'Test connection' }));
    expect(await row.findByText('Connected')).toBeVisible();
    expect(row.getByText('claude-haiku-5-5 answered')).toBeVisible();
    expect(bridge.testConnection).toHaveBeenCalledWith('anthropic');
  });

  it('shows the reason a check failed', async () => {
    bridge.testConnection.mockResolvedValue({ ok: false, error: 'invalid x-api-key' });
    const row = await openRow('Anthropic');
    fireEvent.click(row.getByRole('button', { name: 'Test connection' }));
    expect(await row.findByText(/invalid x-api-key/i)).toBeVisible();
    expect(row.getByText('Failed')).toBeVisible();
  });

  it('removes on the second press, and reads the list again even when removal fails', async () => {
    bridge.remove.mockRejectedValue(new Error('Two employees still use it.'));
    const row = await openRow('Anthropic');
    fireEvent.click(row.getByRole('button', { name: 'Remove' }));
    expect(bridge.remove).not.toHaveBeenCalled();
    const readsBefore = bridge.list.mock.calls.length;
    fireEvent.click(row.getByRole('button', { name: 'Remove provider' }));
    expect(await row.findByText(/two employees still use it/i)).toBeVisible();
    expect(bridge.remove).toHaveBeenCalledWith('anthropic');
    await waitFor(() => expect(bridge.list.mock.calls.length).toBeGreaterThan(readsBefore));
  });

  it('has Search index ask again whether its provider can be used, after a switch and a removal', async () => {
    const stats = vi.fn(async () => ({ problem: null }));
    function SearchIndex() {
      useRagStats('c1');
      return null;
    }
    renderWithBridge(
      <>
        <ProvidersSection />
        <SearchIndex />
      </>,
      { providers: bridge, settings, rag: { stats } },
    );
    fireEvent.click(await screen.findByRole('switch', { name: 'Enable Ollama (Local)' }));
    await waitFor(() => expect(stats).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: 'Configure Ollama (Local)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove provider' }));
    await waitFor(() => expect(stats).toHaveBeenCalledTimes(3));
  });
});

describe('the Ollama model', () => {
  const savedModel = () => JSON.parse(bridge.update.mock.calls.at(-1)?.[0].configJson as string);

  it('offers what the server has, then hosted models it does not list', async () => {
    const row = await openRow('Ollama (Local)');
    const list = await row.findByLabelText('Choose a model');
    const local = await within(list).findByRole('group', { name: 'On this server' });
    expect(within(local).getAllByRole('option')).toHaveLength(2);
    expect(within(list).getByRole('group', { name: 'Ollama Cloud' })).toBeInTheDocument();
    expect(row.getByText('2 on this server.')).toBeVisible();
  });

  it('saves a chosen model and keeps the server address', async () => {
    const row = await openRow('Ollama (Local)');
    await row.findByText('2 on this server.');
    fireEvent.change(row.getByLabelText('Choose a model'), { target: { value: 'qwen3:4b' } });
    await waitFor(() => expect(bridge.update).toHaveBeenCalled());
    expect(savedModel()).toEqual({
      baseUrl: 'http://localhost:11434/api',
      defaultModel: 'qwen3:4b',
    });
  });

  it('saves a model typed by hand', async () => {
    const user = userEvent.setup();
    const row = await openRow('Ollama (Local)');
    const field = row.getByLabelText('Default model');
    await user.clear(field);
    await user.type(field, 'my-model:latest{Enter}');
    await waitFor(() => expect(savedModel().defaultModel).toBe('my-model:latest'));
  });

  // A server that refuses the request still answers with the configured
  // default, which must not be offered as a model it was found to have.
  it('reports a refusing server and offers none of its answers as installed', async () => {
    bridge.listModels.mockResolvedValue({
      status: 'error',
      models: ['llama3.1:8b'],
      detail: '401 Unauthorized',
    });
    const row = await openRow('Ollama (Local)');
    expect(await row.findByText(/refused the request \(401 Unauthorized\)/)).toBeVisible();
    expect(row.queryByRole('group', { name: 'On this server' })).toBeNull();
  });
});

describe('the cloud models of Ollama under Local Only', () => {
  const cloudOptions = async (row: Awaited<ReturnType<typeof openRow>>) => {
    const list = await row.findByLabelText('Choose a model');
    return within(within(list).getByRole('group', { name: 'Ollama Cloud' })).getAllByRole('option');
  };

  it('cannot be chosen, and say that they are blocked', async () => {
    maxTier = 'local';
    const row = await openRow('Ollama (Local)');
    expect(await row.findByText('Blocked')).toBeVisible();
    expect(row.getByText(/run on Ollama's servers, so Local Only blocks them/)).toBeVisible();
    for (const option of await cloudOptions(row)) {
      expect(option).toBeDisabled();
      expect(option).toHaveTextContent(/ \(blocked\)$/);
    }
    expect(row.getByRole('option', { name: 'qwen3:4b' })).toBeEnabled();
  });

  it('are found under a local name too', async () => {
    maxTier = 'local';
    bridge.listModels.mockResolvedValue({
      status: 'ok',
      models: ['my-notes:latest', 'qwen3:4b'],
      remoteModels: ['my-notes:latest'],
    });
    const row = await openRow('Ollama (Local)');
    expect(await row.findByRole('option', { name: 'my-notes:latest (blocked)' })).toBeDisabled();
    expect(row.getByRole('option', { name: 'qwen3:4b' })).toBeEnabled();
  });

  it('are named when one is the default already', async () => {
    maxTier = 'local';
    providers = providers.map((p) => ({ ...p, defaultModel: 'gpt-oss:120b-cloud' }));
    const row = await openRow('Ollama (Local)');
    expect(
      await row.findByText(/^gpt-oss:120b-cloud counts as a cloud model, so Local Only blocks it/),
    ).toBeVisible();
    expect(row.getByText('Blocked')).toBeVisible();
  });

  it.each(['open-source-cloud', 'proprietary-cloud'] as const)(
    'can be chosen under %s',
    async (tier) => {
      maxTier = tier;
      const row = await openRow('Ollama (Local)');
      await waitFor(() => expect(settings.getPrivacy).toHaveBeenCalled());
      for (const option of await cloudOptions(row)) {
        expect(option).toBeEnabled();
        expect(option).not.toHaveTextContent('blocked');
      }
      expect(row.queryByText('Blocked')).toBeNull();
    },
  );

  it('are looked at again after the default model has changed', async () => {
    maxTier = 'local';
    const row = await openRow('Ollama (Local)');
    await row.findByText('2 on this server.');
    const before = settings.getPrivacy.mock.calls.length;
    fireEvent.change(row.getByLabelText('Choose a model'), { target: { value: 'qwen3:4b' } });
    await waitFor(() => expect(settings.getPrivacy.mock.calls.length).toBeGreaterThan(before));
  });
});

describe('the default model of a custom server', () => {
  it('can be named later, and keeps the server address', async () => {
    providers = [
      {
        id: 'office',
        name: 'Office server',
        kind: 'custom-openai',
        privacyTier: 'proprietary-cloud',
        enabled: true,
        baseUrl: 'https://models.example.com/v1',
      },
    ] as ProviderConfig[];
    const user = userEvent.setup();
    const row = await openRow('Office server');
    await user.type(row.getByLabelText('Default model'), 'qwen3-32b{Enter}');
    await waitFor(() =>
      expect(bridge.update).toHaveBeenCalledWith({
        providerId: 'office',
        configJson: '{"baseUrl":"https://models.example.com/v1","defaultModel":"qwen3-32b"}',
      }),
    );
  });

  it('is not asked of a provider whose models are known', async () => {
    const row = await openRow('Anthropic');
    expect(row.queryByLabelText('Default model')).toBeNull();
  });
});

describe('adding a provider', () => {
  async function openDialog() {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Add provider' }));
    return within(await screen.findByRole('dialog', { name: 'Add provider' }));
  }

  it('asks a custom server for its address and a model before it can be added', async () => {
    const dialog = await openDialog();
    fireEvent.change(dialog.getByLabelText('Type'), { target: { value: 'custom-openai' } });
    const submit = dialog.getByRole('button', { name: 'Add provider' });
    expect(submit).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Server address'), {
      target: { value: 'https://models.example.com/v1' },
    });
    expect(submit).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Default model'), { target: { value: 'qwen3-32b' } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(bridge.add).toHaveBeenCalledWith({
        name: 'OpenAI-compatible',
        kind: 'custom-openai',
        privacyTier: 'proprietary-cloud',
        apiKey: undefined,
        configJson: '{"baseUrl":"https://models.example.com/v1","defaultModel":"qwen3-32b"}',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the dialog open with the reason when adding fails', async () => {
    bridge.add.mockRejectedValue(new Error('The keychain is locked.'));
    const dialog = await openDialog();
    fireEvent.click(dialog.getByRole('button', { name: 'Add provider' }));
    expect(await dialog.findByText(/the keychain is locked/i)).toBeVisible();
  });

  it('lets a name of the operator’s own survive a change of type', async () => {
    const dialog = await openDialog();
    fireEvent.change(dialog.getByLabelText('Type'), { target: { value: 'groq' } });
    expect(dialog.getByLabelText('Name')).toHaveValue('Groq');
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Work account' } });
    fireEvent.change(dialog.getByLabelText('Type'), { target: { value: 'openai' } });
    expect(dialog.getByLabelText('Name')).toHaveValue('Work account');
  });

  it('offers Local only for a kind that a person can run', async () => {
    const dialog = await openDialog();
    const tiers = () =>
      within(dialog.getByLabelText('Privacy tier'))
        .getAllByRole('option')
        .map((option) => option.textContent);
    const choose = (kind: string) =>
      fireEvent.change(dialog.getByLabelText('Type'), { target: { value: kind } });

    for (const { value } of PROVIDER_KINDS) {
      choose(value);
      const offersLocal = value === 'ollama' || value === 'custom-openai';
      expect(tiers(), value).toEqual([
        ...(offersLocal ? ['Local'] : []),
        'Open-Source Cloud',
        'Proprietary Cloud',
      ]);
    }
  });

  it('does not keep Local when the type changes to one that cannot be', async () => {
    const dialog = await openDialog();
    fireEvent.change(dialog.getByLabelText('Type'), { target: { value: 'ollama' } });
    expect(dialog.getByLabelText('Privacy tier')).toHaveValue('local');
    fireEvent.change(dialog.getByLabelText('Type'), { target: { value: 'openai' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add provider' }));
    await waitFor(() =>
      expect(bridge.add).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'openai', privacyTier: 'proprietary-cloud' }),
      ),
    );
  });

  it('starts a kind that cannot be Local on the tier it is read as', () => {
    for (const { value, defaultTier } of PROVIDER_KINDS) {
      if (canBeLocal(value)) continue;
      expect(defaultTier, value).toBe(providerPrivacyTier(value, 'local'));
    }
  });

  // OpenRouter resells proprietary models; starting it a tier lower would let
  // work reach them under the Open-Source Cloud limit.
  it('starts every kind that can reach a proprietary model on that tier', () => {
    const tiers = Object.fromEntries(PROVIDER_KINDS.map((kind) => [kind.value, kind.defaultTier]));
    for (const kind of ['anthropic', 'openai', 'google', 'openrouter', 'custom-openai']) {
      expect(tiers[kind], kind).toBe('proprietary-cloud');
    }
    expect(tiers.ollama).toBe('local');
  });
});
