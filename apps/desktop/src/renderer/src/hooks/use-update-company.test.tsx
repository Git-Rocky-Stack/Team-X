/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Company } from '@team-x/shared-types';
import { act, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useCompanies } from './use-companies.js';
import { useFinish } from './use-finish.js';
import { changeCompany } from './use-update-company.js';

import { useDashboardLayoutPreferences } from '@/features/dashboard/use-dashboard-layout-preferences.js';
import { useUserGuide } from '@/features/user-guide/use-user-guide.js';
import { useAppStore } from '@/store/app-store.js';
import { company, installBridge, renderQueryHook } from '@/test/harness';

/** Written by another part of the app since this screen last read the workspace. */
const stored = company({
  theme: 'light',
  settings: { theme: 'light', proactive: { enabled: true } } as Company['settings'],
});
const update = vi.fn();

beforeEach(() => {
  update.mockReset().mockReturnValue(new Promise(() => undefined));
  installBridge({ companies: { list: async () => [stored], update } });
  useAppStore.setState({ companyId: stored.id });
});

function setup() {
  const { result } = renderQueryHook(() => {
    const current = useCompanies().data?.[0] ?? null;
    return {
      current,
      finish: useFinish(),
      guide: useUserGuide({ company: current, employeeCount: 1 }),
      layout: useDashboardLayoutPreferences(current),
    };
  });
  return result;
}

describe('saving one workspace setting', () => {
  it.each([
    ['theme', 'the finish', (s) => s.finish.setFinish('dark')],
    ['userGuide', 'a guide line', (s) => s.guide.toggleTask('settings-reviewed', true)],
    ['dashboardLayout', 'a dashboard panel', (s) => s.layout.setPanelVisible('agentRuns', false)],
  ] as const satisfies readonly [
    string,
    string,
    (state: ReturnType<typeof setup>['current']) => void,
  ][])('sends only %s for %s, and keeps the rest on screen', async (key, _name, change) => {
    const result = setup();
    await waitFor(() => expect(result.current.current).not.toBeNull());
    act(() => change(result.current));

    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(Object.keys(update.mock.calls[0]?.[0].settings)).toEqual([key]);
    // At once, while main has not answered yet.
    expect(result.current.current?.settings).toMatchObject({ proactive: { enabled: true } });
    expect(result.current.current?.settings).toHaveProperty(key);
  });
});

describe('changeCompany', () => {
  it('merges settings the way main does: a key set to null goes', () => {
    const before = company({ settings: { theme: 'light', defaultProviderId: 'p-1' } });
    const request = { companyId: before.id, name: 'Acme', settings: { defaultProviderId: null } };
    expect(changeCompany(before, request)).toEqual({
      ...before,
      name: 'Acme',
      settings: { theme: 'light' },
    });
  });

  it('leaves the settings alone when none are sent', () => {
    const before = company({ settings: { theme: 'light' } });
    expect(changeCompany(before, { companyId: before.id, icon: null })).toEqual(before);
  });
});
