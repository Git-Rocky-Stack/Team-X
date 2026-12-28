import type {
  ApprovalItem,
  ApprovalItemKind,
  ApprovalItemStatus,
  BudgetScopeKind,
} from '@team-x/shared-types';

import { BUDGET_SCOPES, type BudgetTargets, budgetTargetName } from './budget-scopes.js';

import type { DetailFact, LampTone } from '@/components/console/index.js';
import { formatUsd, humanize } from '@/lib/format.js';

export const APPROVAL_KIND_LABELS: Record<ApprovalItemKind, string> = {
  'authority-request': 'Authority',
  'budget-exception': 'Budget',
  'delegation-request': 'Delegation',
  'planner-request': 'Plan',
  'runtime-request': 'Runtime',
  'routine-request': 'Routine',
  'deliverable-review': 'Deliverable',
  'artifact-publish': 'Publishing',
};

export const APPROVAL_STATUSES: Record<ApprovalItemStatus, { label: string; tone: LampTone }> = {
  pending: { label: 'Waiting', tone: 'hold' },
  approved: { label: 'Approved', tone: 'go' },
  denied: { label: 'Denied', tone: 'off' },
  dismissed: { label: 'Dismissed', tone: 'off' },
  expired: { label: 'Expired', tone: 'off' },
};

export interface ApprovalNames {
  extensions: ReadonlyMap<string, string>;
  targets: BudgetTargets;
}

export interface ApprovalText {
  /** The question being asked, with names in place of ids. */
  title: string;
  /** Written by the requester. Empty when they gave none. */
  reason: string;
  facts: DetailFact[];
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const isBudgetScope = (value: string): value is BudgetScopeKind =>
  BUDGET_SCOPES.some((scope) => scope.value === value);

function describeAuthority(item: ApprovalItem, names: ApprovalNames): ApprovalText {
  const payload = item.payload ?? {};
  const extensionId = text(payload.extensionId) || item.subjectRefId;
  const extension = names.extensions.get(extensionId) ?? 'An extension';
  const resource = text(payload.resourceId);
  const isPath = payload.resourceKind === 'path';
  const named = resource ? humanize(resource).toLowerCase() : 'a capability';
  const capability = resource === '*' ? 'every capability' : named;
  return {
    title: isPath
      ? `${extension} asks to use a folder or file`
      : `${extension} asks for ${capability}`,
    reason: text(payload.reason),
    facts: [
      { label: isPath ? 'Path' : 'Capability', value: resource || 'Not given' },
      ...(text(payload.requestedPermission)
        ? [{ label: 'Permission', value: humanize(text(payload.requestedPermission)) }]
        : []),
      {
        label: 'Counts for',
        value: 'Every employee in this workspace, with all their tools, while the skill is on',
      },
    ],
  };
}

function describeBudget(item: ApprovalItem, names: ApprovalNames): ApprovalText {
  const payload = item.payload ?? {};
  const scope = text(payload.scopeKind);
  const target = isBudgetScope(scope)
    ? budgetTargetName(names.targets, scope, text(payload.scopeRefId))
    : 'A budget';
  return {
    title: `Spend by ${target} is past the approval line`,
    reason: '',
    facts: [
      { label: 'Spent this month', value: formatUsd(text(payload.currentSpendUsd) || null) },
      {
        label: 'Approval needed above',
        value: formatUsd(text(payload.requireApprovalAboveUsd) || null, 'Not set'),
      },
      { label: 'Hard cap', value: formatUsd(text(payload.hardCapUsd) || null, 'Not set') },
    ],
  };
}

const SCORE_PARTS = [
  ['roleFit', 'Role fit'],
  ['load', 'Load'],
  ['availability', 'Availability'],
  ['pastPerformance', 'Past performance'],
] as const;

/** Why the planner picked this assignee, so the score can be judged before it opens a ticket. */
function describeDelegation(item: ApprovalItem): ApprovalText {
  const payload = item.payload ?? {};
  const breakdown = (payload.scoreBreakdown ?? {}) as Record<string, unknown>;
  const score = (value: unknown) => (typeof value === 'number' ? value.toFixed(2) : 'Not scored');
  const attempt = payload.attemptCount;
  return {
    title: `Give "${text(payload.subtaskTitle) || 'a subtask'}" to ${text(payload.assigneeName) || 'an employee'}`,
    reason: text(payload.description),
    facts: [
      { label: 'Overall score', value: score(payload.assigneeScore) },
      ...SCORE_PARTS.map(([key, label]) => ({ label, value: score(breakdown[key]) })),
      ...(payload.fallbackUsed === true
        ? [
            {
              label: 'Choice',
              value:
                typeof attempt === 'number' ? `Fallback, on attempt ${attempt}` : 'Fallback choice',
            },
          ]
        : []),
    ],
  };
}

export function describeApproval(item: ApprovalItem, names: ApprovalNames): ApprovalText {
  switch (item.kind) {
    case 'authority-request':
      return describeAuthority(item, names);
    case 'budget-exception':
      return describeBudget(item, names);
    case 'delegation-request':
      return describeDelegation(item);
    default:
      return { title: item.summary, reason: '', facts: [] };
  }
}
