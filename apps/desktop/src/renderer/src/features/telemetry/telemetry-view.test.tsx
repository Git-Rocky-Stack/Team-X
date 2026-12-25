/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TelemetryView } from './telemetry-view.js';

import { toDateInput } from '@/lib/date-input.js';
import { addDays, endOfDay, startOfDay } from '@/lib/local-day.js';
import { type TelemetrySubview, useAppStore } from '@/store/app-store.js';

const STATS = {
  totalRuns: 12,
  totalTokens: 51_000,
  totalCostUsd: '4.25',
  unpricedRuns: 0,
  avgLatencyMs: 900,
  totalToolCalls: 7,
};

const EMPLOYEE_STATS = [
  { employeeId: 'e1', totalRuns: 2, totalTokens: 900, avgLatencyMs: 20, costUsd: '1.50' },
  { employeeId: 'e2', totalRuns: 9, totalTokens: 100, avgLatencyMs: 10, costUsd: '0.25' },
  { employeeId: 'gone', totalRuns: 5, totalTokens: 500, avgLatencyMs: 15, costUsd: '0' },
].map((row) => ({ ...row, unpricedRuns: 0, totalToolCalls: 0 }));

const COST = [
  {
    provider: 'anthropic',
    model: 'sonnet',
    totalRuns: 3,
    totalTokens: 100,
    costUsd: '3.00',
    unpricedRuns: 0,
  },
  {
    provider: 'openai',
    model: 'mini',
    totalRuns: 4,
    totalTokens: 200,
    costUsd: '1.00',
    unpricedRuns: 0,
  },
  {
    provider: 'anthropic',
    model: 'haiku',
    totalRuns: 5,
    totalTokens: 300,
    costUsd: '0.50',
    unpricedRuns: 0,
  },
];

function makeBridge() {
  return {
    telemetry: {
      companyStats: vi.fn().mockResolvedValue(STATS),
      dailyUsage: vi.fn().mockResolvedValue([]),
      employeeStats: vi.fn().mockResolvedValue(EMPLOYEE_STATS),
      costBreakdown: vi.fn().mockResolvedValue(COST),
    },
    employees: {
      list: vi.fn().mockResolvedValue([
        { id: 'e1', name: 'Amara Osei', title: 'CTO' },
        { id: 'e2', name: 'Zoe Lind', title: 'QA Engineer' },
      ]),
    },
    budgets: { overview: vi.fn().mockResolvedValue({ activePolicyCount: 2 }) },
    approvals: { list: vi.fn().mockResolvedValue([]) },
    operators: { list: vi.fn().mockResolvedValue([]) },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
}

let bridge: ReturnType<typeof makeBridge>;

function mount(subview: TelemetrySubview, companyId: string | null = 'c1') {
  useAppStore.setState({ companyId, telemetrySubview: subview, activeView: 'telemetry' });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TelemetryView />
    </QueryClientProvider>,
  );
}

/** What the last request asked for. */
function lastRequest(call: ReturnType<typeof vi.fn>) {
  return call.mock.lastCall?.[0] as Record<string, unknown>;
}

const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]?.firstChild?.textContent);

beforeEach(() => {
  bridge = makeBridge();
  (window as unknown as { teamx: unknown }).teamx = bridge;
});

describe('TelemetryView', () => {
  it('asks for a workspace when none is selected', () => {
    const { container } = mount('company', null);
    expect(container.querySelector('[data-telemetry-view-state="no-company"]')).not.toBeNull();
    expect(bridge.telemetry.companyStats).not.toHaveBeenCalled();
  });

  it('starts on every kind of run, and marks the one that is chosen', async () => {
    const user = userEvent.setup();
    const { container } = mount('company');
    const chip = (kind: string) =>
      container.querySelector(`[data-telemetry-kind-filter="${kind}"]`) as HTMLElement;
    expect(chip('all')).toHaveAttribute('aria-pressed', 'true');

    await user.click(chip('copilot'));
    expect(chip('copilot')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('all')).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([
    ['company', ['companyStats', 'dailyUsage']],
    ['employees', ['employeeStats']],
    ['cost', ['costBreakdown']],
  ] as const)('sends the chosen run kind with the %s requests', async (subview, calls) => {
    const user = userEvent.setup();
    mount(subview);
    for (const call of calls) {
      await waitFor(() => expect(bridge.telemetry[call]).toHaveBeenCalled());
      expect(lastRequest(bridge.telemetry[call])).toMatchObject({ companyId: 'c1' });
      expect(lastRequest(bridge.telemetry[call]).kind).toBeUndefined();
    }

    await user.click(screen.getByRole('button', { name: 'Agentic' }));
    for (const call of calls) {
      await waitFor(() => expect(lastRequest(bridge.telemetry[call]).kind).toBe('agentic'));
    }
  });
});

describe('company telemetry', () => {
  it('shows the totals and asks for thirty whole days', async () => {
    const { container } = mount('company');
    await waitFor(() =>
      expect(container.querySelector('[data-telemetry-stat="total-runs"]')).toHaveTextContent('12'),
    );
    const { fromMs, toMs } = lastRequest(bridge.telemetry.dailyUsage) as {
      fromMs: number;
      toMs: number;
    };
    expect(fromMs).toBe(addDays(startOfDay(Date.now()), -29));
    expect(toMs).toBe(endOfDay(Date.now()));
  });

  it('says which spend has no price instead of showing it as nothing', async () => {
    bridge.telemetry.companyStats.mockResolvedValue({ ...STATS, unpricedRuns: 3 });
    bridge.telemetry.dailyUsage.mockResolvedValue([
      {
        day: toDateInput(Date.now()),
        totalRuns: 2,
        totalTokens: 80,
        costUsd: '0',
        unpricedRuns: 2,
      },
    ]);
    mount('company');
    expect(await screen.findByText('At least $4.25')).toBeInTheDocument();
    expect(screen.getByText(/The cost of 3 runs is not fully included/)).toBeInTheDocument();
    expect(screen.getByText('No run in the last 30 days has a price')).toBeInTheDocument();
    expect(screen.getByText(/The cost of 2 runs is not fully included/)).toBeInTheDocument();
  });

  it('opens budgets from the governance readout', async () => {
    const user = userEvent.setup();
    const { container } = mount('company');
    const governance = container.querySelector('[data-telemetry-governance]') as HTMLElement;
    await user.click(within(governance).getByRole('button', { name: /active budgets/i }));
    expect(useAppStore.getState()).toMatchObject({
      activeView: 'autonomy',
      autonomySubview: 'budgets',
    });
  });

  it('offers a retry when the history cannot be read', async () => {
    bridge.telemetry.companyStats.mockRejectedValueOnce(new Error('locked'));
    const user = userEvent.setup();
    const { container } = mount('company');
    await waitFor(() =>
      expect(container.querySelector('[data-telemetry-company-state="error"]')).not.toBeNull(),
    );
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(container.querySelector('[data-telemetry-stat="total-runs"]')).not.toBeNull(),
    );
  });
});

describe('employee telemetry', () => {
  it('sorts by runs first and says so in words', async () => {
    mount('employees');
    expect(await screen.findByText('Runs, highest first')).toBeInTheDocument();
    expect(names()).toEqual(['Zoe Lind', 'Former employee', 'Amara Osei']);
    expect(screen.getByRole('columnheader', { name: 'Runs' })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('sorts names from A on the first press and reverses on the second', async () => {
    const user = userEvent.setup();
    mount('employees');
    await user.click(await screen.findByRole('button', { name: 'Employee' }));
    expect(names()).toEqual(['Amara Osei', 'Former employee', 'Zoe Lind']);
    expect(screen.getByText('Employee, A to Z')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Employee' }));
    expect(names()).toEqual(['Zoe Lind', 'Former employee', 'Amara Osei']);
  });

  it('says whose spend is not known', async () => {
    bridge.telemetry.employeeStats.mockResolvedValue([
      { ...EMPLOYEE_STATS[0], unpricedRuns: 1 },
      { ...EMPLOYEE_STATS[1], costUsd: '0', unpricedRuns: 9 },
    ]);
    mount('employees');
    expect(await screen.findByText('At least $1.50')).toBeInTheDocument();
    expect(screen.getByText('No price')).toBeInTheDocument();
    expect(screen.getByText(/The cost of 10 runs is not fully included/)).toBeInTheDocument();
  });

  it('never shows an internal id for someone who has left', async () => {
    mount('employees');
    expect(await screen.findByText('Former employee')).toBeInTheDocument();
    expect(screen.queryByText('gone')).not.toBeInTheDocument();
  });

  it.each(['loading', 'error', 'empty'] as const)('has an honest %s state', async (state) => {
    if (state === 'loading') {
      bridge.telemetry.employeeStats.mockReturnValue(new Promise(() => undefined));
    } else if (state === 'error') {
      bridge.telemetry.employeeStats.mockRejectedValue(new Error('locked'));
    } else {
      bridge.telemetry.employeeStats.mockResolvedValue([]);
    }
    const { container } = mount('employees');
    await waitFor(() =>
      expect(container.querySelector(`[data-telemetry-employees-state="${state}"]`)).not.toBeNull(),
    );
  });
});

describe('cost telemetry', () => {
  it('says which spend has no price instead of showing it as free', async () => {
    bridge.telemetry.costBreakdown.mockResolvedValue([
      { ...COST[0], unpricedRuns: 1 },
      { ...COST[1], costUsd: '0', unpricedRuns: 4 },
      COST[2],
    ]);
    mount('cost');
    expect(await screen.findByText('$3.00, 1 without a price')).toBeInTheDocument();
    expect(screen.getByText('No price')).toBeInTheDocument();
    expect(
      screen.getByText(/The cost of 5 runs is not fully included.*sonnet and mini\./),
    ).toBeInTheDocument();
  });

  it('adds a provider up across its models', async () => {
    mount('cost');
    const plate = (await screen.findByText('Spend by provider')).closest('.plate') as HTMLElement;
    expect(within(plate).getByText('$3.50')).toBeInTheDocument();
    expect(within(plate).getByText('$1.00')).toBeInTheDocument();
  });

  it('asks for the last thirty whole days, and for everything on All time', async () => {
    const user = userEvent.setup();
    mount('cost');
    await waitFor(() => expect(bridge.telemetry.costBreakdown).toHaveBeenCalled());
    const { fromMs, toMs } = lastRequest(bridge.telemetry.costBreakdown) as {
      fromMs: number;
      toMs: number;
    };
    expect(fromMs).toBe(addDays(startOfDay(Date.now()), -29));
    expect(toMs).toBe(endOfDay(Date.now()));

    await user.click(screen.getByRole('button', { name: 'All time' }));
    await waitFor(() => expect(lastRequest(bridge.telemetry.costBreakdown).fromMs).toBeUndefined());
  });

  it('keeps the period keys in reach while a period loads or fails', async () => {
    bridge.telemetry.costBreakdown.mockRejectedValue(new Error('locked'));
    const { container } = mount('cost');
    expect(screen.getByRole('button', { name: '7 days' })).toBeInTheDocument();
    await waitFor(() =>
      expect(container.querySelector('[data-telemetry-cost-state="error"]')).not.toBeNull(),
    );
    expect(screen.getByRole('button', { name: '7 days' })).toBeInTheDocument();
  });

  it('leaves the spend bars out when nothing was spent', async () => {
    bridge.telemetry.costBreakdown.mockResolvedValue(COST.map((row) => ({ ...row, costUsd: '0' })));
    mount('cost');
    expect(await screen.findByText('Every model')).toBeInTheDocument();
    expect(screen.queryByText('Spend by provider')).not.toBeInTheDocument();
  });
});
