/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { ApprovalItem, ApprovalItemStatus } from '@team-x/shared-types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import { ApprovalsPanel } from './approvals-panel.js';

import { company, installBridge, renderView } from '@/test/harness';

const request = (status: ApprovalItemStatus) =>
  ({
    id: status,
    companyId: 'co-1',
    kind: 'planner-request',
    status,
    priority: 'medium',
    summary: `The ${status} one`,
    createdAt: 1,
  }) as unknown as ApprovalItem;

it('lists a request as decided only when somebody decided it', async () => {
  const items = (['pending', 'approved', 'denied', 'expired'] as const).map(request);
  installBridge({ approvals: { list: async () => items } });
  renderView(<ApprovalsPanel companyId="co-1" company={company()} />);
  const shown = () => screen.getAllByText(/^The \w+ one$/).map((title) => title.textContent);
  expect(await screen.findByText('The pending one')).toBeVisible();
  expect(shown()).toEqual(['The pending one']);

  await userEvent.click(screen.getByRole('button', { name: 'Decided' }));
  expect(shown()).toEqual(['The approved one', 'The denied one']);

  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(shown()).toHaveLength(4);
});
