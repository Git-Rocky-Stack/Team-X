/**
 * The scan row of the Autonomy plate, when the workspace changes under it.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { useQuery } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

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

it('looks again at what waits once work of its own is switched off everywhere', async () => {
  const getPending = vi.fn(async () => ({ isReplying: false, waiting: [] }));
  function OpenConversation() {
    useQuery({ queryKey: ['chat-waiting', 'thread-1'], queryFn: getPending });
    return null;
  }
  const settings = { enabled: true, autonomyMode: 'balanced' };
  renderWithBridge(
    <>
      <AutonomyPlate companyId="co-1" />
      <OpenConversation />
    </>,
    {
      settings: {
        getExtensions: async () => settings,
        getProactive: async () => settings,
        setProactive: async () => undefined,
      },
      proactive: { getState: async () => ({ enabled: true, activeWork: 0, queuedWork: 0 }) },
    },
  );
  await waitFor(() => expect(getPending).toHaveBeenCalledTimes(1));
  await userEvent.click(await screen.findByRole('switch'));
  await waitFor(() => expect(getPending).toHaveBeenCalledTimes(2));
});

it('promises no permission under Autonomous', async () => {
  const settings = { enabled: false, autonomyMode: 'autonomous' };
  renderWithBridge(<AutonomyPlate companyId="co-1" />, {
    settings: { getExtensions: async () => settings, getProactive: async () => settings },
  });
  expect(
    await screen.findByText(
      'Extensions switch on at once. What they may do is still limited by the level and by roles.',
    ),
  ).toBeVisible();
});
