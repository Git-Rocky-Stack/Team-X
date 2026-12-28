import type { TelemetryKindFilter } from '@team-x/shared-types';
import { useState } from 'react';

import { CompanyTelemetry } from './company-telemetry.js';
import { CostBreakdown } from './cost-breakdown.js';
import { EmployeeTelemetry } from './employee-telemetry.js';

import {
  Plate,
  Readout,
  Segmented,
  type SegmentedOption,
  type SubTab,
  SubTabs,
  ViewHeader,
  ViewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useApprovals } from '@/hooks/use-approvals.js';
import { useBudgetOverview } from '@/hooks/use-budgets.js';
import { useOperators } from '@/hooks/use-operators.js';
import { type TelemetrySubview, useAppStore } from '@/store/app-store.js';

const SUBTABS: readonly SubTab<TelemetrySubview>[] = [
  { value: 'company', label: 'Company' },
  { value: 'employees', label: 'Employees' },
  { value: 'cost', label: 'Cost' },
];

const KIND_FILTERS: readonly SegmentedOption<TelemetryKindFilter>[] = [
  { value: 'all', label: 'All', 'data-telemetry-kind-filter': 'all' },
  { value: 'work', label: 'Work', 'data-telemetry-kind-filter': 'work' },
  { value: 'agentic', label: 'Agentic', 'data-telemetry-kind-filter': 'agentic' },
  { value: 'copilot', label: 'Copilot', 'data-telemetry-kind-filter': 'copilot' },
];

const SUBVIEW_COPY: Record<TelemetrySubview, { title: string; description: string }> = {
  company: {
    title: 'Company telemetry',
    description: 'Runs, tokens, and spend across the workspace.',
  },
  employees: {
    title: 'Employee telemetry',
    description: 'Compare output, latency, and spend. Select a column heading to sort.',
  },
  cost: {
    title: 'Cost telemetry',
    description: 'Where the money goes, by provider and model.',
  },
};

/** What is limiting spend right now, with a way through to change it. */
function GovernanceSummary({ companyId }: { companyId: string }) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setAutonomySubview = useAppStore((s) => s.setAutonomySubview);
  const budgets = useBudgetOverview(companyId);
  const approvals = useApprovals(companyId, undefined, 'pending');
  const operators = useOperators(companyId);

  function readout(query: { isLoading: boolean; isError: boolean }, count: number | undefined) {
    if (query.isLoading) return 'Loading';
    return query.isError ? 'Unavailable' : String(count ?? 0);
  }

  function open(subview: 'budgets' | 'approvals' | 'access') {
    setAutonomySubview(subview);
    setActiveView('autonomy');
  }

  return (
    <Plate title="Governance" data-telemetry-governance="">
      <div className="grid grid-cols-3 gap-6">
        <Readout
          label="Active budgets"
          value={readout(budgets, budgets.data?.activePolicyCount)}
          onClick={() => open('budgets')}
        />
        <Readout
          label="Pending approvals"
          value={readout(approvals, approvals.data?.length)}
          onClick={() => open('approvals')}
        />
        <Readout
          label="Operators"
          value={readout(operators, operators.data?.length)}
          onClick={() => open('access')}
        />
      </div>
    </Plate>
  );
}

/** Runs, tokens and spend. One run-kind filter applies to every subview. */
export function TelemetryView() {
  const companyId = useAppStore((s) => s.companyId);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const subview = useAppStore((s) => s.telemetrySubview);
  const setSubview = useAppStore((s) => s.setTelemetrySubview);
  const [kindFilter, setKindFilter] = useState<TelemetryKindFilter>('all');

  if (!companyId) {
    return (
      <div className="rack" data-telemetry-view="" data-telemetry-view-state="no-company">
        <ViewState
          state="empty"
          title="No workspace selected"
          description="Pick or create a workspace to see its runs and spend."
          action={
            <Button variant="outline" size="xs" onClick={() => setActiveView('dashboard')}>
              Open Dashboard
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="rack" data-telemetry-view="">
      <SubTabs label="Telemetry views" tabs={SUBTABS} value={subview} onChange={setSubview} />
      <div className="rack">
        <ViewHeader
          {...SUBVIEW_COPY[subview]}
          actions={
            <Segmented
              label="Run kind"
              options={KIND_FILTERS}
              value={kindFilter}
              onChange={setKindFilter}
            />
          }
        />
        {subview === 'company' ? (
          <>
            <CompanyTelemetry companyId={companyId} kindFilter={kindFilter} />
            <GovernanceSummary companyId={companyId} />
          </>
        ) : null}
        {subview === 'employees' ? (
          <EmployeeTelemetry companyId={companyId} kindFilter={kindFilter} />
        ) : null}
        {subview === 'cost' ? (
          <CostBreakdown companyId={companyId} kindFilter={kindFilter} />
        ) : null}
      </div>
    </div>
  );
}
