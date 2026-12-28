/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { TelemetryRecentRunRow } from '@team-x/shared-types';
import { screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useDashboardAgentRuns } from './use-dashboard-agent-runs.js';

import { installBridge, renderView } from '@/test/harness';

const row = (id: string) =>
  ({
    runId: id,
    threadId: `thread-${id}`,
    threadSubject: `Audit ${id}`,
    status: 'success',
    costUsd: '0',
    costStatus: 'known',
    startedAt: 1,
    endedAt: 2,
  }) as TelemetryRecentRunRow;

function Runs({ companyId }: { companyId: string }) {
  const { runs } = useDashboardAgentRuns(companyId);
  return <p>{runs.map((run) => run.label).join(', ') || 'none'}</p>;
}

it('shows the runs again on the way back to the dashboard, and only those of its workspace', async () => {
  const recentRuns = vi.fn(async ({ companyId }: { companyId: string }) => [row(companyId)]);
  installBridge({ telemetry: { recentRuns } });
  const { rerender } = renderView(<Runs key="first visit" companyId="co-1" />);
  expect(await screen.findByText('Audit co-1')).toBeInTheDocument();

  rerender(<Runs key="second visit" companyId="co-1" />);
  expect(screen.getByText('Audit co-1')).toBeInTheDocument();
  await waitFor(() => expect(recentRuns).toHaveBeenCalled());
  expect(screen.getByText('Audit co-1')).toBeInTheDocument();

  rerender(<Runs key="second visit" companyId="co-2" />);
  expect(await screen.findByText('Audit co-2')).toBeInTheDocument();
});
