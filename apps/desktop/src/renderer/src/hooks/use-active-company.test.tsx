/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Company } from '@team-x/shared-types';
import { act, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useActiveCompany } from './use-active-company.js';
import { useImportCompanyPackage } from './use-company-portability.js';
import { useEventRefresh } from './use-event-refresh.js';

import { useAppStore } from '@/store/app-store.js';
import { company, installBridge, renderQueryHook } from '@/test/harness';

const first = company({ id: 'co-1', name: 'Northwind' });
const second = company({ id: 'co-2', name: 'Contoso' });
const list = vi.fn<() => Promise<Company[]>>();
const importPackage = vi.fn();
let bridge: ReturnType<typeof installBridge>;

beforeEach(() => {
  list.mockReset().mockResolvedValue([first, second]);
  importPackage.mockReset();
  bridge = installBridge({ companies: { list, importPackage } });
});

const openId = () => useAppStore.getState().companyId;

function setup() {
  return renderQueryHook(() => {
    useEventRefresh();
    return { active: useActiveCompany(), importPackage: useImportCompanyPackage() };
  });
}

describe('useActiveCompany', () => {
  it('opens the first workspace at launch', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.active).toEqual(first));
    expect(openId()).toBe('co-1');
  });

  it('keeps the open workspace, and touches nothing while the list loads', async () => {
    useAppStore.setState({ companyId: 'co-2' });
    const { result } = setup();
    expect(result.current.active).toBeNull();
    expect(openId()).toBe('co-2');
    await waitFor(() => expect(result.current.active).toEqual(second));
  });

  it('opens another when the open one is deleted elsewhere', async () => {
    useAppStore.setState({ companyId: 'co-2' });
    const { result } = setup();
    await waitFor(() => expect(result.current.active).toEqual(second));
    list.mockResolvedValue([first]);
    bridge.emit({ type: 'company.deleted', companyId: 'co-2' });
    await waitFor(() => expect(openId()).toBe('co-1'));
  });

  it('never opens an archived workspace', async () => {
    list.mockResolvedValue([{ ...first, status: 'archived' }, second]);
    setup();
    await waitFor(() => expect(openId()).toBe('co-2'));
  });

  it('stays on a workspace that has just been imported', async () => {
    const { result } = setup();
    await waitFor(() => expect(openId()).toBe('co-1'));

    const imported = company({ id: 'co-3', name: 'Imported' });
    importPackage.mockResolvedValue({ companyId: 'co-3' });
    // The list crosses a process boundary, so it arrives well after the import has finished.
    list.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([first, second, imported]), 20)),
    );
    act(() =>
      result.current.importPackage.mutate({ packageRef: 'C:/pack.zip' } as never, {
        onSuccess: (response) => useAppStore.getState().setCompanyId(response.companyId),
      }),
    );

    await waitFor(() => expect(result.current.active).toEqual(imported));
    expect(openId()).toBe('co-3');
  });
});
