/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { COPILOT_CATEGORIES, type CopilotInsight } from '@team-x/shared-types';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CopilotSidebar } from './copilot-sidebar.js';

import { useAppStore } from '@/store/app-store.js';

const copilot = { insights: vi.fn(), dismiss: vi.fn(), ask: vi.fn(), export: vi.fn() };
const execute = vi.fn();
const setCopilotWeights = vi.fn();

function insight(overrides: Partial<CopilotInsight> = {}): CopilotInsight {
  return {
    id: 'ins-1',
    companyId: 'co-1',
    severity: 'warning',
    category: 'cost',
    title: 'Spend is climbing',
    detail: 'Spend doubled since Monday.',
    actionSuggestion: null,
    actionIntent: null,
    actionEntitiesJson: null,
    createdAt: 1,
    dismissedAt: null,
    expiresAt: null,
    ...overrides,
  } as CopilotInsight;
}

async function openDrawer(insights: CopilotInsight[] = [insight()]) {
  copilot.insights.mockResolvedValue({ insights, nextCursor: null });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <CopilotSidebar />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(copilot.insights).toHaveBeenCalled());
}

const pad = (hook: string, value: string) =>
  document.querySelector<HTMLButtonElement>(
    `[data-copilot-${hook}="${value}"]`,
  ) as HTMLButtonElement;

beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { teamx: unknown }).teamx = {
    copilot,
    command: { execute },
    settings: { setCopilotWeights },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
  useAppStore.setState({ copilotSidebarOpen: true, companyId: 'co-1' });
});

describe('Copilot drawer filters', () => {
  it('offers every category and severity', async () => {
    await openDrawer();
    for (const category of COPILOT_CATEGORIES)
      expect(pad('category-filter', category)).toBeVisible();
    for (const severity of ['all', 'critical', 'warning', 'info']) {
      expect(pad('severity-filter', severity)).toBeVisible();
    }
  });

  it('asks for insights that match both filters', async () => {
    await openDrawer();
    fireEvent.click(pad('category-filter', 'cost'));
    fireEvent.click(pad('severity-filter', 'critical'));
    expect(pad('category-filter', 'cost')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(copilot.insights).toHaveBeenLastCalledWith({
        companyId: 'co-1',
        category: 'cost',
        severity: 'critical',
      }),
    );
  });
});

describe('Copilot drawer export', () => {
  it('exports this workspace with the current filters', async () => {
    copilot.export.mockResolvedValue({
      rowCount: 1,
      filePath: 'C:\\out\\insights.json',
      truncated: false,
    });
    await openDrawer();
    fireEvent.click(pad('category-filter', 'cost'));
    fireEvent.click(pad('export-format', 'json'));
    await waitFor(() =>
      expect(copilot.export).toHaveBeenCalledWith({
        format: 'json',
        scope: 'company',
        companyId: 'co-1',
        category: 'cost',
      }),
    );
    expect(await screen.findByText(/Exported 1 insight to insights\.json/)).toBeVisible();
  });

  it('leaves the workspace out when exporting all of them, and says when a file is cut short', async () => {
    copilot.export.mockResolvedValue({ rowCount: 9, filePath: '/tmp/all.csv', truncated: true });
    await openDrawer();
    fireEvent.click(pad('export-scope', 'all'));
    fireEvent.click(pad('export-format', 'csv'));
    await waitFor(() =>
      expect(copilot.export).toHaveBeenCalledWith({ format: 'csv', scope: 'all' }),
    );
    expect(await screen.findByText(/cut short/)).toBeVisible();
  });

  it('shows why an export failed', async () => {
    copilot.export.mockRejectedValue(new Error('The disk is full.'));
    await openDrawer();
    fireEvent.click(pad('export-format', 'json'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The disk is full.');
  });
});

describe('Copilot drawer questions', () => {
  it('opens the answer in the chat drawer and closes itself', async () => {
    copilot.ask.mockResolvedValue({ runId: 'r-1', threadId: 'th-1' });
    await openDrawer();
    const input = screen.getByLabelText('Ask the Copilot');
    fireEvent.change(input, { target: { value: '  Why is it slow?  ' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await waitFor(() =>
      expect(copilot.ask).toHaveBeenCalledWith({ companyId: 'co-1', text: 'Why is it slow?' }),
    );
    await waitFor(() => expect(useAppStore.getState().copilotSidebarOpen).toBe(false));
  });

  it('shows a failed question, keeps the text, and clears the error on the next edit', async () => {
    copilot.ask.mockRejectedValue(new Error('No provider is enabled.'));
    await openDrawer();
    const input = screen.getByLabelText('Ask the Copilot');
    fireEvent.change(input, { target: { value: 'Why is it slow?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No provider is enabled.');
    expect(input).toHaveValue('Why is it slow?');
    fireEvent.change(input, { target: { value: 'Why is it slow today?' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Copilot drawer insights', () => {
  it('says so when an insight could not be dismissed', async () => {
    copilot.dismiss.mockRejectedValue(new Error('The database is locked.'));
    await openDrawer();
    fireEvent.click(await screen.findByRole('button', { name: /dismiss insight/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
  });

  it('offers a weight change after a dismissal and applies it', async () => {
    copilot.dismiss.mockResolvedValue({
      feedbackSuggestion: { category: 'cost', suggestedWeight: 0.5 },
    });
    setCopilotWeights.mockResolvedValue({});
    await openDrawer();
    fireEvent.click(await screen.findByRole('button', { name: /dismiss insight/i }));
    expect(await screen.findByText('Reduce Cost insights to 0.5x?')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(setCopilotWeights).toHaveBeenCalledWith({ companyId: 'co-1', weights: { cost: 0.5 } }),
    );
  });

  it('asks before running a suggestion that needs confirming', async () => {
    execute
      .mockResolvedValueOnce({ kind: 'needs_confirmation', summary: 'Close ticket t-1?' })
      .mockResolvedValueOnce({ kind: 'ok', intent: 'close_ticket', summary: 'Closed ticket t-1' });
    await openDrawer([
      insight({
        actionSuggestion: 'Close the stale ticket',
        actionIntent: 'close_ticket',
        actionEntitiesJson: '{"ticketId":"t-1"}',
      }),
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'Close the stale ticket' }));
    const row = (await screen.findByText('Close ticket t-1?')).closest('li') as HTMLElement;
    expect(execute).toHaveBeenLastCalledWith(expect.objectContaining({ confirmed: false }));

    fireEvent.click(within(row).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Closed ticket t-1')).toBeVisible();
    expect(execute).toHaveBeenLastCalledWith(
      expect.objectContaining({
        confirmed: true,
        actorId: 'copilot',
        entities: { ticketId: 't-1' },
      }),
    );
  });
});
