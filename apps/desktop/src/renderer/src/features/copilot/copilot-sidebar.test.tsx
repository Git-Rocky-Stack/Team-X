/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { COPILOT_CATEGORIES, type CopilotInsight } from '@team-x/shared-types';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { suggestedActionGuide } from '../../../../main/services/copilot-drafts.js';
import { resolveView } from '../command/command-logic.js';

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
  return client;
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
});

describe('what an insight suggests', () => {
  /** An insight as the analyzer stores it. */
  const suggesting = (
    actionSuggestion: string,
    actionIntent: string | null,
    entities: Record<string, string> = {},
  ) =>
    insight({
      actionSuggestion,
      actionIntent,
      actionEntitiesJson: actionIntent && JSON.stringify(entities),
    });
  const rowOf = (text: string) => screen.getByText(text).closest('li') as HTMLElement;

  it('is a line of text when there is no action for it', async () => {
    await openDrawer([suggesting('Close the stale ticket', null)]);
    expect(await screen.findByText('Close the stale ticket')).toBeVisible();
    const buttons = within(rowOf('Close the stale ticket')).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Dismiss']);
  });

  it('shows every text it will use before it runs, and runs exactly that', async () => {
    execute.mockResolvedValue({
      kind: 'ok',
      intent: 'create_ticket',
      summary: 'Completed: filed ticket Fix login',
    });
    const entities = { title: 'Fix login', description: 'It is blank.', priority: 'critical' };
    await openDrawer([suggesting('File this', 'create_ticket', entities)]);

    const button = await screen.findByRole('button', { name: 'File this' });
    const row = rowOf('File this');
    expect(row).toHaveTextContent('Create ticket');
    for (const text of ['Title', 'Description', 'Priority', ...Object.values(entities)]) {
      expect(within(row).getByText(text)).toBeVisible();
    }
    expect(execute).not.toHaveBeenCalled();

    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText('Completed: filed ticket Fix login')).toBeVisible();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith({
      intent: 'create_ticket',
      entities,
      companyId: 'co-1',
      confirmed: false,
      actorId: 'copilot',
    });
  });

  // It used an action with an id in it. The analyzer cannot write one: the model never sees an id.
  it('asks before running a suggestion that needs confirming', async () => {
    execute
      .mockResolvedValueOnce({
        kind: 'needs_confirmation',
        gateKind: 'write-side',
        summary: 'Break down the Atlas project?',
      })
      .mockResolvedValueOnce({
        kind: 'ok',
        intent: 'complex_request',
        summary: 'Delegated',
        runId: 'r-1',
        threadId: 'th-1',
      });
    await openDrawer([suggesting('Break down the Atlas project', 'complex_request')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Break down the Atlas project' }));
    const row = (await screen.findByText('Break down the Atlas project?')).closest(
      'li',
    ) as HTMLElement;
    const sent = {
      intent: 'complex_request',
      entities: {},
      // The agent gets the words on the button as its task.
      rawText: 'Break down the Atlas project',
      companyId: 'co-1',
      actorId: 'copilot',
    };
    expect(execute).toHaveBeenLastCalledWith({ ...sent, confirmed: false });
    // The question can cut a long task short, so the task stays in sight.
    expect(within(row).getByText('Break down the Atlas project')).toBeVisible();

    fireEvent.click(within(row).getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/The Copilot is working on it/)).toBeVisible();
    expect(execute).toHaveBeenLastCalledWith({ ...sent, confirmed: true });
  });

  it('confirms what was asked about, also when the insight has changed since', async () => {
    execute.mockResolvedValue({
      kind: 'needs_confirmation',
      gateKind: 'write-side',
      summary: 'Break down Atlas?',
    });
    const client = await openDrawer([suggesting('Break down Atlas', 'complex_request')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Break down Atlas' }));
    await screen.findByText('Break down Atlas?');

    copilot.insights.mockResolvedValue({
      insights: [
        { ...suggesting('Break down Borealis', 'complex_request'), title: 'Borealis is late' },
      ],
      nextCursor: null,
    });
    await act(() => client.invalidateQueries());
    await screen.findByText('Borealis is late');

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
    expect(execute).toHaveBeenLastCalledWith(
      expect.objectContaining({ rawText: 'Break down Atlas', confirmed: true }),
    );
  });

  it('opens the view it suggests and closes the drawer', async () => {
    execute.mockResolvedValue({
      kind: 'ok',
      intent: 'show_view',
      summary: 'Navigate to telemetry',
    });
    useAppStore.setState({ activeView: 'dashboard' });
    await openDrawer([suggesting('See the spend', 'show_view', { view: 'telemetry' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'See the spend' }));
    await waitFor(() => expect(useAppStore.getState().activeView).toBe('telemetry'));
    expect(useAppStore.getState().copilotSidebarOpen).toBe(false);
  });

  it('offers no button for a view that does not exist', async () => {
    await openDrawer([suggesting('See the moon', 'show_view', { view: 'moon' })]);
    expect(await screen.findByText('See the moon')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'See the moon' })).toBeNull();
  });

  it('knows every view the model is told about', () => {
    const views = /one of ([\w, -]+)/.exec(
      suggestedActionGuide()
        .split('\n')
        .find((line) => line.includes('show_view')) ?? '',
    )?.[1];
    const names = views?.split(', ') ?? [];
    expect(names.length).toBeGreaterThan(5);
    expect(names.map(resolveView)).toEqual(names);
  });

  it('says why it did not run', async () => {
    execute.mockResolvedValue({
      kind: 'error',
      code: 'handler_error',
      message: 'The database is locked.',
    });
    await openDrawer([suggesting('Look', 'search_vault', { query: 'api spec' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Look' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
  });
});
