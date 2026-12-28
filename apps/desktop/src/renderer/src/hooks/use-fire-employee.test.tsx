/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { useQueryClient } from '@tanstack/react-query';
import type { OrgchartGetResponse } from '@team-x/shared-types';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useFireEmployee } from './use-fire-employee.js';

import { employee, installBridge, renderQueryHook } from '@/test/harness';

const CHART = ['orgchart', 'co-1'];
const edge = (managerId: string, reportId: string) => ({
  id: `${managerId}-${reportId}`,
  managerId,
  reportId,
  createdAt: 1,
});

function setup(fire: () => Promise<void>) {
  installBridge({ employees: { fire } });
  const { result } = renderQueryHook(() => ({
    fire: useFireEmployee('co-1'),
    client: useQueryClient(),
  }));
  const before: OrgchartGetResponse = {
    employees: ['ada', 'bo', 'cy', 'di'].map((id) => employee({ id, name: id })),
    edges: [edge('ada', 'bo'), edge('bo', 'cy')],
    rootIds: ['ada', 'di'],
  };
  result.current.client.setQueryData(CHART, before);
  const chart = () => result.current.client.getQueryData<OrgchartGetResponse>(CHART);
  return { before, chart, fireOne: (id: string) => act(() => result.current.fire.mutate(id)) };
}

const lines = (chart: OrgchartGetResponse | undefined) =>
  chart?.edges.map(({ managerId, reportId }) => `${managerId} > ${reportId}`);

describe('useFireEmployee', () => {
  it('moves the reports up to the manager at once', async () => {
    const { chart, fireOne } = setup(() => new Promise(() => undefined));
    fireOne('bo');
    await waitFor(() => expect(lines(chart())).toEqual(['ada > cy']));
    expect(chart()?.employees.map(({ id }) => id)).toEqual(['ada', 'cy', 'di']);
    expect(chart()?.rootIds).toEqual(['ada', 'di']);
  });

  it('puts the reports at the top when nobody is above them', async () => {
    const { chart, fireOne } = setup(() => new Promise(() => undefined));
    fireOne('ada');
    await waitFor(() => expect(chart()?.rootIds).toEqual(['di', 'bo']));
    expect(lines(chart())).toEqual(['bo > cy']);
  });

  it('puts the chart back when it fails', async () => {
    const fire = vi.fn().mockRejectedValue(new Error('locked'));
    const { before, chart, fireOne } = setup(fire);
    fireOne('bo');
    await waitFor(() => expect(fire).toHaveBeenCalled());
    await waitFor(() => expect(chart()).toEqual(before));
  });
});
