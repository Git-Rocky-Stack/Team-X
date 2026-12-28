import type { Company } from '@team-x/shared-types';

import {
  DEFAULT_DASHBOARD_LAYOUT,
  type DashboardLayoutState,
  type DashboardPanelKey,
  dashboardLayoutFromCompanySettings,
  resetDashboardLayout,
  setDashboardPanelVisibility,
  withDashboardLayoutInCompanySettings,
} from './dashboard-layout.js';

import { useUpdateCompany } from '@/hooks/use-update-company.js';
import { errorMessage } from '@/lib/errors.js';

interface UseDashboardLayoutPreferencesResult {
  layout: DashboardLayoutState;
  layoutDirty: boolean;
  isSaving: boolean;
  error: string | null;
  setPanelVisible: (panel: DashboardPanelKey, visible: boolean) => void;
  resetPanels: () => void;
}

export function useDashboardLayoutPreferences(
  company: Company | null,
): UseDashboardLayoutPreferencesResult {
  const layout = dashboardLayoutFromCompanySettings(company?.settings);
  const layoutDirty =
    layout.agentRuns !== DEFAULT_DASHBOARD_LAYOUT.agentRuns ||
    layout.employeeQueues !== DEFAULT_DASHBOARD_LAYOUT.employeeQueues;

  const mutation = useUpdateCompany();

  function persistLayout(nextLayout: DashboardLayoutState) {
    if (!company) return;
    const { dashboardLayout } = withDashboardLayoutInCompanySettings(company.settings, nextLayout);
    mutation.mutate({ companyId: company.id, settings: { dashboardLayout } });
  }

  return {
    layout,
    layoutDirty,
    isSaving: mutation.isPending,
    error: mutation.error
      ? errorMessage(mutation.error, 'The dashboard layout was not saved.')
      : null,
    setPanelVisible: (panel, visible) => {
      persistLayout(setDashboardPanelVisibility(layout, panel, visible));
    },
    resetPanels: () => {
      persistLayout(resetDashboardLayout());
    },
  };
}
