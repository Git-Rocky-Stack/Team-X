/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Project } from '@team-x/shared-types';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectsView } from './projects-view.js';

import { employee, installBridge, renderView } from '@/test/harness';

const project = {
  id: 'proj-1',
  companyId: 'co-1',
  title: 'New website',
  status: 'planning',
  targetDate: null,
  priority: 'medium',
} as Project;
const update = vi.fn();

beforeEach(() => {
  update.mockReset().mockResolvedValue(undefined);
  installBridge({ projects: { list: async () => [project], update } });
});

async function dropOnActive() {
  renderView(<ProjectsView companyId="co-1" employees={[employee()]} />);
  await screen.findByText('New website');
  const lane = document.querySelector('[data-board-column="active"]') as HTMLElement;
  fireEvent.drop(lane, { dataTransfer: { getData: () => 'proj-1' } });
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith({ projectId: 'proj-1', status: 'active' }),
  );
}

describe('dragging a project', () => {
  it('changes its status', async () => {
    await dropOnActive();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says why it went back', async () => {
    update.mockRejectedValue(new Error('The database is locked.'));
    await dropOnActive();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The project was not moved. The database is locked.',
    );
  });
});
