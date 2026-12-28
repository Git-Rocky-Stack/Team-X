/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { CopilotInsight } from '@team-x/shared-types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { CopilotDashboardWidget } from './copilot-dashboard-widget.js';

import { useAppStore } from '@/store/app-store.js';
import { installBridge, renderView } from '@/test/harness';

const insight = {
  id: 'ins-1',
  companyId: 'co-1',
  severity: 'warning',
  category: 'cost',
  title: 'Spend is climbing',
  detail: 'Spend doubled since Monday.',
  createdAt: 1,
} as CopilotInsight;

it('says why an insight came back after Dismiss', async () => {
  const dismiss = vi.fn().mockRejectedValue(new Error('The database is locked.'));
  installBridge({
    copilot: { insights: async () => ({ insights: [insight], nextCursor: null }), dismiss },
  });
  useAppStore.setState({ companyId: 'co-1' });
  renderView(<CopilotDashboardWidget />);
  await userEvent.click(
    await screen.findByRole('button', { name: 'Dismiss insight: Spend is climbing' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('The database is locked.');
  expect(await screen.findByText('Spend is climbing')).toBeInTheDocument();
});
