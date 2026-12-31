/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VaultView } from './vault-view.js';

const BRIEF = {
  id: 'f1',
  companyId: 'c1',
  filename: 'f1',
  originalName: 'Launch brief.docx',
  mimeType: 'application/octet-stream',
  sizeBytes: 184_220,
  sha256: '9f86d081884c7d65',
  vaultPath: 'vault/f1',
  tags: ['launch'],
  uploadedBy: 'user',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};
const FORECAST = { ...BRIEF, id: 'f2', originalName: 'Forecast.xlsx', tags: [] };

function makeBridge() {
  return {
    vault: {
      list: vi.fn().mockResolvedValue([BRIEF, FORECAST]),
      stats: vi.fn().mockResolvedValue({ fileCount: 2, totalBytes: 368_440 }),
      search: vi.fn().mockResolvedValue([FORECAST]),
      upload: vi.fn().mockResolvedValue({ fileId: 'f3' }),
      verify: vi.fn().mockResolvedValue({ ok: true }),
      delete: vi.fn().mockResolvedValue(undefined),
      reveal: vi.fn().mockResolvedValue(undefined),
    },
    system: {
      selectFiles: vi.fn().mockResolvedValue({ canceled: false, filePaths: ['C:\\in\\a.txt'] }),
    },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
}

let bridge: ReturnType<typeof makeBridge>;

function mount(companyId: string | null = 'c1') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <VaultView companyId={companyId} />
    </QueryClientProvider>,
  );
}

async function openBrief() {
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole('button', { name: 'Launch brief.docx' }));
  return { user, drawer: within(await screen.findByRole('dialog')) };
}

beforeEach(() => {
  bridge = makeBridge();
  (window as unknown as { teamx: unknown }).teamx = bridge;
});

describe('VaultView: the list', () => {
  it('lists the files under a count of all of them', async () => {
    mount();
    expect(await screen.findByText('Launch brief.docx')).toBeInTheDocument();
    expect(screen.getByText('Forecast.xlsx')).toBeInTheDocument();
    expect(await screen.findByText(/^2 files, 368 KB in total/)).toBeInTheDocument();
  });

  it('asks for a workspace when none is selected', () => {
    mount(null);
    expect(screen.getByText('No workspace selected')).toBeInTheDocument();
    expect(bridge.vault.list).not.toHaveBeenCalled();
  });

  it('reports a failed load as a failure, never as an empty vault', async () => {
    bridge.vault.list.mockRejectedValueOnce(new Error('disk unplugged'));
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText('Disk unplugged')).toBeInTheDocument();
    expect(screen.queryByText('The vault is empty')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Launch brief.docx')).toBeInTheDocument();
  });
});

describe('VaultView: search', () => {
  async function searchFor(text: string) {
    const user = userEvent.setup();
    mount();
    await screen.findByText('Launch brief.docx');
    await user.type(screen.getByLabelText('Search files'), text);
  }

  it('narrows the list to the matches', async () => {
    await searchFor('q4');
    await waitFor(() => expect(screen.queryByText('Launch brief.docx')).not.toBeInTheDocument());
    expect(await screen.findByText('Forecast.xlsx')).toBeInTheDocument();
  });

  it('says so when nothing matches, and what it did not look into', async () => {
    bridge.vault.search.mockResolvedValue([]);
    await searchFor('q4');
    expect(await screen.findByText('No files match')).toBeInTheDocument();
    expect(
      screen.getByText(
        /files that can hold passwords, such as \.env, credentials\.json and secrets\.yaml, if you added them after v3\.7\.0\./,
      ),
    ).toBeInTheDocument();
  });

  it('reports a failed search as a failure, never as no matches', async () => {
    bridge.vault.search.mockRejectedValue(new Error('index is damaged'));
    await searchFor('q4');
    expect(await screen.findByText('Index is damaged')).toBeInTheDocument();
    expect(screen.queryByText('No files match')).not.toBeInTheDocument();
  });
});

describe('VaultView: upload', () => {
  it('adds every file that was picked', async () => {
    const user = userEvent.setup();
    bridge.system.selectFiles.mockResolvedValue({ canceled: false, filePaths: ['C:\\a', 'C:\\b'] });
    mount();
    await user.click(await screen.findByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(bridge.vault.upload).toHaveBeenCalledTimes(2));
  });

  it('keeps going past a file that fails, and names it', async () => {
    const user = userEvent.setup();
    bridge.system.selectFiles.mockResolvedValue({
      canceled: false,
      filePaths: ['C:\\in\\locked.pst', 'C:\\in\\fine.txt'],
    });
    bridge.vault.upload.mockRejectedValueOnce(new Error('file is in use'));
    mount();
    await user.click(await screen.findByRole('button', { name: 'Upload' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('locked.pst: File is in use');
    expect(bridge.vault.upload).toHaveBeenLastCalledWith({
      companyId: 'c1',
      sourcePath: 'C:\\in\\fine.txt',
    });
  });

  it('does nothing when the picker is dismissed', async () => {
    const user = userEvent.setup();
    bridge.system.selectFiles.mockResolvedValue({ canceled: true, filePaths: [] });
    mount();
    await user.click(await screen.findByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(bridge.system.selectFiles).toHaveBeenCalled());
    expect(bridge.vault.upload).not.toHaveBeenCalled();
  });
});

describe('VaultView: one file', () => {
  it('says whether the file is still the one that was added', async () => {
    const { user, drawer } = await openBrief();
    await user.click(drawer.getByRole('button', { name: 'Verify' }));
    expect(await drawer.findByText('Intact')).toBeInTheDocument();

    bridge.vault.verify.mockResolvedValue({ ok: false });
    await user.click(drawer.getByRole('button', { name: 'Verify' }));
    expect(await drawer.findByText('Changed', { selector: 'output *' })).toBeInTheDocument();
  });

  it('shows why a check could not run', async () => {
    bridge.vault.verify.mockRejectedValue(new Error('file is missing'));
    const { user, drawer } = await openBrief();
    await user.click(drawer.getByRole('button', { name: 'Verify' }));
    expect(await drawer.findByText('File is missing')).toBeInTheDocument();
  });

  it('deletes only after a second press, then closes', async () => {
    const { user, drawer } = await openBrief();
    await user.click(drawer.getByRole('button', { name: 'Delete' }));
    expect(bridge.vault.delete).not.toHaveBeenCalled();

    await user.click(drawer.getByRole('button', { name: 'Delete file' }));
    await waitFor(() => expect(bridge.vault.delete).toHaveBeenCalledWith('f1'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
