/**
 * Boot phase 5h, part two: which workspaces start no work. The reasons are read
 * back after a restart and when an archived workspace returns, and the budget
 * reason follows approvals and the month.
 */

import type { ApprovalReviewedPayload, PauseReason } from '@team-x/shared-types';

import type { EventBus } from '../orchestrator/event-bus.js';
import type { Orchestrator } from '../orchestrator/index.js';
import type { BudgetGovernanceService } from '../services/budget-governance-service.js';

import type { Repositories } from './repositories.js';

const MONTH_CHECK_INTERVAL_MS = 60_000;

export interface CompanyPausesDeps {
  companiesRepo: Pick<Repositories['companiesRepo'], 'list'>;
  meetingsRepo: Pick<Repositories['meetingsRepo'], 'getActive'>;
  bus: Pick<EventBus, 'subscribe'>;
  orchestrator: Pick<Orchestrator, 'restoreCompanyPause'>;
  budgets: Pick<BudgetGovernanceService, 'reevaluateCompanyPause'>;
  now?: () => Date;
}

export function startCompanyPauses(deps: CompanyPausesDeps): { stop(): void } {
  const { companiesRepo, meetingsRepo, bus, orchestrator, budgets } = deps;
  const now = deps.now ?? (() => new Date());

  const listLiveCompanies = () =>
    companiesRepo.list().filter((company) => company.status !== 'archived');

  function matchBudgetPause(companyId: string): void {
    void budgets.reevaluateCompanyPause(companyId).catch((err: unknown) => {
      console.error(`[main] budget pause check failed for company=${companyId}:`, err);
    });
  }

  function matchAllBudgetPauses(): void {
    for (const { id } of listLiveCompanies()) matchBudgetPause(id);
  }

  function restorePause(companyId: string, status?: string): void {
    const reasons: PauseReason[] = [];
    if (status === 'paused') reasons.push('person');
    if (status === 'budget-paused') reasons.push('budget');
    if (meetingsRepo.getActive(companyId)) reasons.push('meeting');
    orchestrator.restoreCompanyPause(companyId, reasons);
    matchBudgetPause(companyId);
  }

  for (const { id, status } of listLiveCompanies()) restorePause(id, status);

  const unsubscribe = bus.subscribe((event) => {
    if (!event.companyId) return;
    // Nobody looked at its budgets while it was archived, and its status is gone.
    if (event.type === 'company.restored') restorePause(event.companyId);
    if (event.type !== 'approval.reviewed') return;
    const { approvalKind } = event.payload as ApprovalReviewedPayload;
    if (approvalKind === 'budget-exception') matchBudgetPause(event.companyId);
  });

  let month = now().getMonth();
  const monthTimer = setInterval(() => {
    if (now().getMonth() === month) return;
    month = now().getMonth();
    matchAllBudgetPauses();
  }, MONTH_CHECK_INTERVAL_MS);
  monthTimer.unref();

  return {
    stop() {
      unsubscribe();
      clearInterval(monthTimer);
    },
  };
}
