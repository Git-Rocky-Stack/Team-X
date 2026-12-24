/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { BudgetLedgerEntry, BudgetOverview, BudgetPolicySummary } from '@team-x/shared-types';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { BudgetsPanel } from './budgets-panel.js';

import { company, installBridge, renderView } from '@/test/harness';

const policy = {
  id: 'policy-1',
  companyId: 'co-1',
  scopeKind: 'company',
  scopeRefId: 'co-1',
  hardCapUsd: '10',
  warningThresholdPct: 80,
  enabled: true,
  currentSpendUsd: '2',
  remainingUsd: '8',
  warningSpendUsd: '8',
  approvalSpendUsd: null,
  alertLevel: 'ok',
  unpricedRunCount: 3,
  unpricedModels: ['house-model'],
  estimatedRunCount: 2,
} as BudgetPolicySummary;

const overview = {
  companySpendUsd: '2',
  unpricedRunCount: 3,
  providerMix: [{ provider: 'openai', amountUsd: '2' }],
  policySummaries: [policy],
} as BudgetOverview;

const charge = (id: string, costStatus: BudgetLedgerEntry['costStatus'], amountUsd: string) =>
  ({
    id,
    costStatus,
    amountUsd,
    scopeKind: 'company',
    scopeRefId: 'co-1',
    model: 'house-model',
    provider: 'openai',
    occurredAt: 1,
  }) as BudgetLedgerEntry;

function setup(over: Partial<BudgetOverview> = {}) {
  installBridge({
    budgets: {
      getOverview: async () => ({ ...overview, ...over }),
      listLedger: async () => [charge('a', 'unknown', '0'), charge('b', 'estimated', '0.5')],
      listApprovals: async () => [],
    },
  });
  renderView(<BudgetsPanel companyId="co-1" company={company()} />);
}

const MISSING = /The cost of 3 runs is not fully included/;

describe('spend without a known price', () => {
  it('is never shown as free among the charges', async () => {
    setup();
    expect(await screen.findByText('No price')).toBeInTheDocument();
    expect(screen.getByText('About $0.50')).toBeInTheDocument();
  });

  it('is named on the limit it can slip past, and in the total', async () => {
    setup();
    const limits = await screen.findByRole('button', { name: /warns at 80%/ });
    expect(limits).toHaveTextContent('3 runs without a price');
    expect(screen.getByText(MISSING)).toBeInTheDocument();

    await userEvent.click(limits);
    const detail = within(screen.getByRole('dialog'));
    expect(detail.getByText(/This cap cannot fully count 3 runs.*house-model/)).toBeInTheDocument();
    expect(detail.getByText('$2.00, partly estimated')).toBeInTheDocument();
  });

  it('shows even when nothing else was spent', async () => {
    setup({ companySpendUsd: '0', providerMix: [], policySummaries: [] });
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
  });
});
