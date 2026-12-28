import type { Company } from '@team-x/shared-types';
import type { ReactNode } from 'react';

import { AccessPanel } from './access-panel.js';
import { AgentImprovementPanel } from './agent-improvement-panel.js';
import { ApprovalsPanel } from './approvals-panel.js';
import { ArtifactsPanel } from './artifacts-panel.js';
import { AutonomyBenchmarkPanel } from './autonomy-benchmark-panel.js';
import { AutonomyDoctorPanel } from './autonomy-doctor-panel.js';
import { BudgetsPanel } from './budgets-panel.js';
import { MemoryPanel } from './memory-panel.js';
import { RoutinesPanel } from './routines-panel.js';
import { RuntimeBindingsPanel } from './runtime-bindings-panel.js';
import { RuntimeOperationsPanel } from './runtime-operations-panel.js';
import { RuntimeProfilesPanel } from './runtime-profiles-panel.js';

import { type SubTab, SubTabs, ViewHeader, ViewState } from '@/components/console/index.js';
import { type AutonomySubview, useAppStore } from '@/store/app-store.js';

/** Daily supervision first, then setup, then diagnostics. */
const AUTONOMY_SUBVIEWS: readonly SubTab<AutonomySubview>[] = [
  { value: 'approvals', label: 'Approvals' },
  { value: 'budgets', label: 'Budgets' },
  { value: 'routines', label: 'Routines' },
  { value: 'runtimes', label: 'Runtimes' },
  { value: 'artifacts', label: 'Artifacts' },
  { value: 'memory', label: 'Memory' },
  { value: 'access', label: 'Access' },
  { value: 'improvement', label: 'Improve' },
  { value: 'benchmarks', label: 'Bench' },
  { value: 'doctor', label: 'Doctor' },
];

const SUBVIEW_COPY: Record<AutonomySubview, { title: string; description: string }> = {
  approvals: {
    title: 'Approvals',
    description: 'Decisions waiting on you: authority, spend over a budget, and planned handoffs.',
  },
  budgets: {
    title: 'Budgets',
    description: 'Spend limits by scope, with warnings and hard stops.',
  },
  routines: {
    title: 'Routines',
    description: 'Recurring work that opens a ticket on a schedule.',
  },
  runtimes: {
    title: 'Runtimes',
    description: 'Where work runs, what is running now, and who runs where.',
  },
  artifacts: {
    title: 'Artifacts',
    description: 'Reports, deliverables, and other outputs of finished work.',
  },
  memory: {
    title: 'Memory',
    description: 'What a thread remembers, and what its next run is told.',
  },
  access: {
    title: 'Access',
    description: 'Who can supervise this workspace, and what each operator may approve.',
  },
  improvement: {
    title: 'Improve',
    description:
      'Scan recent failures and stalled tickets, and open a fix ticket for each pattern.',
  },
  benchmarks: {
    title: 'Benchmarks',
    description: 'Replay fixed scenarios to check recovery, duplicate prevention, and spend.',
  },
  doctor: {
    title: 'Doctor',
    description: 'Check the database, runtimes, secrets, providers, and budgets for faults.',
  },
};

function renderPanel(subview: AutonomySubview, companyId: string, company: Company): ReactNode {
  switch (subview) {
    case 'approvals':
      return <ApprovalsPanel companyId={companyId} company={company} />;
    case 'budgets':
      return <BudgetsPanel companyId={companyId} company={company} />;
    case 'routines':
      return <RoutinesPanel companyId={companyId} />;
    case 'runtimes':
      return (
        <>
          <RuntimeProfilesPanel companyId={companyId} />
          <RuntimeOperationsPanel companyId={companyId} />
          <RuntimeBindingsPanel companyId={companyId} />
        </>
      );
    case 'artifacts':
      return <ArtifactsPanel companyId={companyId} />;
    case 'memory':
      return <MemoryPanel companyId={companyId} />;
    case 'access':
      return <AccessPanel companyId={companyId} />;
    case 'improvement':
      return <AgentImprovementPanel companyId={companyId} />;
    case 'benchmarks':
      return <AutonomyBenchmarkPanel companyId={companyId} />;
    case 'doctor':
      return <AutonomyDoctorPanel companyId={companyId} />;
  }
}

interface AutonomyViewProps {
  company: Company | null;
  companyId: string | null;
}

export function AutonomyView({ company, companyId }: AutonomyViewProps) {
  const subview = useAppStore((state) => state.autonomySubview);
  const setSubview = useAppStore((state) => state.setAutonomySubview);

  if (!companyId || !company) {
    return (
      <div className="rack" data-autonomy-view="">
        <ViewState
          state="empty"
          title="No workspace selected"
          description="Pick or create a workspace to supervise its agents."
        />
      </div>
    );
  }

  return (
    <div className="rack" data-autonomy-view="">
      <SubTabs
        label="Autonomy views"
        tabs={AUTONOMY_SUBVIEWS}
        value={subview}
        onChange={setSubview}
      />
      <div className="rack" data-autonomy-subview={subview}>
        <ViewHeader {...SUBVIEW_COPY[subview]} />
        {renderPanel(subview, companyId, company)}
      </div>
    </div>
  );
}
