import type { ApprovalItem, ApprovalItemKind, Company } from '@team-x/shared-types';
import { useMemo, useState } from 'react';

import { ApprovalDetail } from './approval-detail.js';
import {
  APPROVAL_KIND_LABELS,
  APPROVAL_STATUSES,
  type ApprovalNames,
  describeApproval,
} from './approval-text.js';
import { useBudgetTargets } from './budget-scopes.js';
import { LoadError } from './load-error.js';

import { Lamp, Plate, Segmented, SubviewState, ViewState } from '@/components/console/index.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useApprovals } from '@/hooks/use-approvals.js';
import { useInstalledExtensions } from '@/hooks/use-extensions.js';
import { formatRelative } from '@/lib/format.js';
import { PRIORITIES, isRaisedPriority, workLabel } from '@/lib/work-labels.js';

type StatusFilter = 'pending' | 'decided' | 'all';
type KindFilter = 'all' | ApprovalItemKind;

const STATUS_FILTERS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'pending', label: 'Waiting' },
  { value: 'decided', label: 'Decided' },
  { value: 'all', label: 'All' },
];

const EMPTY_TITLES: Record<StatusFilter, string> = {
  pending: 'Nothing is waiting on you',
  decided: 'No decisions yet',
  all: 'No requests yet',
};

function matchesStatus(item: ApprovalItem, filter: StatusFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'pending':
      return item.status === 'pending';
    case 'decided':
      // An expired request is one that nobody decided.
      return item.status !== 'pending' && item.status !== 'expired';
  }
}

function ApprovalRow({
  item,
  title,
  onOpen,
}: { item: ApprovalItem; title: string; onOpen: () => void }) {
  const status = APPROVAL_STATUSES[item.status];
  const priority = workLabel(PRIORITIES, item.priority);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="display-row py-3"
      data-approval-card={item.id}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-strong">{title}</span>
        <span className="block text-caption text-muted-foreground">
          {APPROVAL_KIND_LABELS[item.kind]}, asked {formatRelative(item.createdAt).toLowerCase()}
        </span>
      </span>
      {isRaisedPriority(item.priority) ? (
        <Lamp label={priority.label} tone={priority.tone} />
      ) : null}
      {item.status === 'pending' ? null : <Lamp label={status.label} tone={status.tone} />}
    </button>
  );
}

/** Requests that wait for a person, whichever service raised them. */
export function ApprovalsPanel({ companyId, company }: { companyId: string; company: Company }) {
  const approvals = useApprovals(companyId);
  const { data: extensions } = useInstalledExtensions(companyId);
  const targets = useBudgetTargets(company);
  const [status, setStatus] = useState<StatusFilter>('pending');
  const [kind, setKind] = useState<KindFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  const names = useMemo<ApprovalNames>(
    () => ({
      extensions: new Map((extensions ?? []).map((extension) => [extension.id, extension.name])),
      targets,
    }),
    [extensions, targets],
  );

  if (approvals.isLoading) return <ViewState state="loading" title="Loading requests" />;
  if (!approvals.data) {
    return (
      <LoadError
        title="Requests could not be loaded"
        error={approvals.error}
        onRetry={() => void approvals.refetch()}
      />
    );
  }

  const items = approvals.data;
  const kinds = [...new Set(items.map((item) => item.kind))];
  // The last request of a kind can leave while its filter is on.
  const activeKind = kind !== 'all' && kinds.includes(kind) ? kind : 'all';
  const visible = items.filter(
    (item) => matchesStatus(item, status) && (activeKind === 'all' || item.kind === activeKind),
  );
  const open = items.find((item) => item.id === openId) ?? null;

  return (
    <div className="rack" data-approvals-panel="">
      <Plate bodyClassName="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Status" options={STATUS_FILTERS} value={status} onChange={setStatus} />
          {kinds.length > 1 ? (
            <Segmented
              label="Kind"
              options={[
                { value: 'all', label: 'Every kind' },
                ...kinds.map((value) => ({ value, label: APPROVAL_KIND_LABELS[value] })),
              ]}
              value={activeKind}
              onChange={setKind}
            />
          ) : null}
        </div>
        {visible.length === 0 ? (
          <SubviewState
            state="empty"
            title={EMPTY_TITLES[status]}
            description={
              status === 'pending'
                ? 'Requests for authority, spend over a budget, and planned handoffs stop here first.'
                : undefined
            }
          />
        ) : (
          <div className="glass divide-y divide-hairline">
            {visible.map((item) => (
              <ApprovalRow
                key={item.id}
                item={item}
                title={describeApproval(item, names).title}
                onOpen={() => setOpenId(item.id)}
              />
            ))}
          </div>
        )}
      </Plate>

      <DetailSheet
        open={open !== null}
        onClose={() => setOpenId(null)}
        label="Request"
        description="What is being asked, and your decision on it."
      >
        {open ? (
          <ApprovalDetail
            key={open.id}
            companyId={companyId}
            item={open}
            description={describeApproval(open, names)}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </DetailSheet>
    </div>
  );
}
