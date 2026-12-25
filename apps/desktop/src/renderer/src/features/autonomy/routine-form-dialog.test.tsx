/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Routine } from '@team-x/shared-types';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { RoutineFormDialog } from './routine-form-dialog.js';

import { employee, installBridge, renderView } from '@/test/harness';

it('can take a routine away from someone who left', async () => {
  const update = vi.fn().mockResolvedValue(undefined);
  installBridge({ routines: { update } });
  const routine = {
    id: 'routine-1',
    name: 'Triage',
    schedule: { triggerKind: 'daily', timeOfDay: '09:00' },
    workConfig: {
      title: 'Triage new tickets',
      description: '',
      assigneeId: 'emp-iris',
      priority: 'medium',
      labels: [],
    },
  } as unknown as Routine;
  renderView(
    <RoutineFormDialog
      routine={routine}
      companyId="co-1"
      employees={[employee()]}
      onClose={vi.fn()}
    />,
  );

  const select = screen.getByLabelText('Assignee');
  expect(select).toHaveDisplayValue('Former employee');
  await userEvent.selectOptions(select, 'Nobody');
  await userEvent.click(screen.getByRole('button', { name: 'Save Routine' }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0]?.[0]).toMatchObject({ workConfig: { assigneeId: null } });
});
