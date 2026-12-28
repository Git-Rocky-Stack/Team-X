import type { BudgetPolicySummary, Company } from '@team-x/shared-types';
import { useState } from 'react';

import { describeApproval } from './approval-text.js';
import { BudgetDetail } from './budget-detail.js';
import { BudgetFormDialog } from './budget-form-dialog.js';
import {
  type BudgetTargets,
  budgetScopeLabel,
  budgetTargetName,
  useBudgetTargets,
} from './budget-scopes.js';
import { budgetAlert, budgetUsed } from './budget-status.js';
import { LoadError } from './load-error.js';
import { useProviderName } from './use-provider-name.js';

import {
  Glass,
  Lamp,
  Meter,
  Plate,
  Readout,
  SubviewState,
  ViewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useBudgetApprovals, useBudgetLedger, useBudgetOverview } from '@/hooks/use-budgets.js';
import { formatCost, unpricedNote } from '@/lib/cost.js';
import { formatDateTime, formatRelative, formatUsd, plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

const NO_EXTENSIONS: ReadonlyMap<string, string> = new Map();

function PolicyRow({
  policy,
  name,
  onOpen,
}: { policy: BudgetPolicySummary; name: string; onOpen: () => void }) {
  const alert = budgetAlert(policy);
  const quiet = policy.enabled && policy.alertLevel === 'ok';
  return (
    <button
      type="button"
      onClick={onOpen}
      className="display-row py-3"
      data-budget-policy={policy.id}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-strong">{name}</span>
        <span className="block text-caption text-muted-foreground">
          {budgetScopeLabel(policy.scopeKind)}, warns at {policy.warningThresholdPct}%
          {policy.unpricedRunCount > 0
            ? `, ${plural(policy.unpricedRunCount, 'run')} without a price`
            : null}
        </span>
      </span>
      {quiet ? null : <Lamp label={alert.label} tone={alert.tone} />}
      <Meter className="w-40 shrink-0" label="Budget used" value={budgetUsed(policy)} />
      <span className="w-40 shrink-0 text-right text-code tabular-nums">
        {formatUsd(policy.currentSpendUsd)} of {formatUsd(policy.hardCapUsd)}
      </span>
    </button>
  );
}

/** Spend over an approval line. Decided under Approvals, listed here because it explains a stop. */
function BudgetApprovalsPlate({
  companyId,
  targets,
}: { companyId: string; targets: BudgetTargets }) {
  const approvals = useBudgetApprovals(companyId);
  const setSubview = useAppStore((state) => state.setAutonomySubview);
  if (approvals.isError) {
    return (
      <LoadError
        title="Waiting approvals could not be loaded"
        error={approvals.error}
        onRetry={() => void approvals.refetch()}
      />
    );
  }
  const items = approvals.data ?? [];
  if (items.length === 0) return null;
  return (
    <Plate
      title="Waiting for approval"
      note={String(items.length)}
      action={
        <Button size="xs" variant="outline" onClick={() => setSubview('approvals')}>
          Open Approvals
        </Button>
      }
    >
      <div className="glass divide-y divide-hairline">
        {items.map((item) => (
          <div key={item.id} className="display-row" data-budget-approval={item.id}>
            <span className="min-w-0 flex-1 truncate text-body-sm">
              {describeApproval(item, { extensions: NO_EXTENSIONS, targets }).title}
            </span>
            <span className="text-caption text-muted-foreground">
              Asked {formatRelative(item.createdAt).toLowerCase()}
            </span>
          </div>
        ))}
      </div>
    </Plate>
  );
}

function LedgerPlate({ companyId, targets }: { companyId: string; targets: BudgetTargets }) {
  const providerName = useProviderName();
  const ledger = useBudgetLedger(companyId);

  function body() {
    if (ledger.isLoading) return <SubviewState state="loading" title="Loading spend" />;
    if (!ledger.data) {
      return (
        <LoadError
          inPlate
          title="Spend could not be loaded"
          error={ledger.error}
          onRetry={() => void ledger.refetch()}
        />
      );
    }
    if (ledger.data.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="Nothing spent yet"
          description="Each finished run that costs money is charged here to its budgets."
        />
      );
    }
    return (
      <Glass className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Charged to</th>
              <th>Scope</th>
              <th>Model</th>
              <th>When</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {ledger.data.map((entry) => (
              <tr key={entry.id} data-budget-ledger={entry.id}>
                <td>{budgetTargetName(targets, entry.scopeKind, entry.scopeRefId)}</td>
                <td className="text-muted-foreground">{budgetScopeLabel(entry.scopeKind)}</td>
                <td className="text-muted-foreground">
                  {entry.model} on {providerName(entry.provider)}
                </td>
                <td className="whitespace-nowrap text-muted-foreground">
                  {formatDateTime(entry.occurredAt)}
                </td>
                <td className="num">{formatCost(entry.amountUsd, entry.costStatus)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Glass>
    );
  }

  return <Plate title="Charges">{body()}</Plate>;
}

export function BudgetsPanel({ companyId, company }: { companyId: string; company: Company }) {
  const overview = useBudgetOverview(companyId);
  const targets = useBudgetTargets(company);
  const providerName = useProviderName();
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ policy: BudgetPolicySummary | null } | null>(null);

  if (overview.isLoading) return <ViewState state="loading" title="Loading budgets" />;
  if (!overview.data) {
    return (
      <LoadError
        title="Budgets could not be loaded"
        error={overview.error}
        onRetry={() => void overview.refetch()}
      />
    );
  }

  const { policySummaries: policies, providerMix, companySpendUsd } = overview.data;
  const missing = unpricedNote(overview.data.unpricedRunCount);
  const nameOf = (policy: BudgetPolicySummary) =>
    budgetTargetName(targets, policy.scopeKind, policy.scopeRefId);
  const open = policies.find((policy) => policy.id === openId) ?? null;

  return (
    <div className="rack" data-budgets-panel="">
      <Plate
        title="Limits"
        note={policies.length > 0 ? String(policies.length) : undefined}
        action={
          <Button size="xs" onClick={() => setForm({ policy: null })}>
            Create Budget
          </Button>
        }
      >
        {policies.length === 0 ? (
          <SubviewState
            state="empty"
            title="No budgets yet"
            description="Until you set one, spending has no limit."
          />
        ) : (
          <div className="glass divide-y divide-hairline">
            {policies.map((policy) => (
              <PolicyRow
                key={policy.id}
                policy={policy}
                name={nameOf(policy)}
                onOpen={() => setOpenId(policy.id)}
              />
            ))}
          </div>
        )}
      </Plate>

      <BudgetApprovalsPlate companyId={companyId} targets={targets} />

      {providerMix.length > 0 || missing ? (
        <Plate title="This month" bodyClassName="flex flex-wrap gap-x-12 gap-y-4">
          <Readout label="All spend" value={formatUsd(companySpendUsd)} />
          {providerMix.map((row) => (
            <Readout
              key={row.provider}
              label={providerName(row.provider)}
              value={formatUsd(row.amountUsd)}
            />
          ))}
          {missing ? <p className="w-full text-body-sm text-hold">{missing}</p> : null}
        </Plate>
      ) : null}

      <LedgerPlate companyId={companyId} targets={targets} />

      <DetailSheet
        open={open !== null}
        onClose={() => setOpenId(null)}
        label="Budget"
        description="Spend, limits and enforcement for one budget."
      >
        {open ? (
          <BudgetDetail
            policy={open}
            name={nameOf(open)}
            onEdit={() => {
              setOpenId(null);
              setForm({ policy: open });
            }}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </DetailSheet>

      {form ? (
        <BudgetFormDialog
          policy={form.policy}
          company={company}
          targets={targets}
          onClose={() => setForm(null)}
        />
      ) : null}
    </div>
  );
}
