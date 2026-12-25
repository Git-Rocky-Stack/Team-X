/**
 * The scan row of the Autonomy plate, when the workspace changes under it.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import { AutonomyPlate } from './autonomy-plate.js';
import { renderWithBridge } from './test-kit.js';

it('does not show the scan of one workspace under another', async () => {
  const proactive = { enabled: true, autonomyMode: 'balanced' };
  const view = renderWithBridge(<AutonomyPlate companyId="co-1" />, {
    settings: { getExtensions: async () => proactive, getProactive: async () => proactive },
    proactive: {
      getState: async () => ({ enabled: true, activeWork: 0, queuedWork: 5 }),
      scanForWork: async () => ({ queuedCount: 3 }),
    },
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Scan for work' }));
  expect(await screen.findByText('The last scan queued 3 tasks.')).toBeVisible();

  view.rerender(<AutonomyPlate companyId="co-2" />);

  expect(await screen.findByText('0 tasks running, 5 queued.')).toBeVisible();
  expect(screen.queryByText('The last scan queued 3 tasks.')).toBeNull();
});
