/** What waits for a decision by a person, and the decisions made. */

export const APPROVAL_ITEM_KINDS = [
  'authority-request',
  'planner-request',
  'runtime-request',
  'routine-request',
  'budget-exception',
  'deliverable-review',
  'artifact-publish',
  /**
   * C4 (audit 2026-05-07) — write-side amber gate moved to the tool layer.
   * `delegate_subtask` no longer inserts into `tickets` directly; it parks
   * the delegation in `pending_delegations` and surfaces it here for
   * operator approval. Materialization on approve creates the actual
   * ticket and emits `task.delegated` with the full score breakdown.
   */
  'delegation-request',
] as const;
export type ApprovalItemKind = (typeof APPROVAL_ITEM_KINDS)[number];

/** `expired`: nobody decided it, and there is nothing left to decide. */
export const APPROVAL_ITEM_STATUSES = [
  'pending',
  'approved',
  'denied',
  'dismissed',
  'expired',
] as const;
export type ApprovalItemStatus = (typeof APPROVAL_ITEM_STATUSES)[number];

export const APPROVAL_DECISION_STATUSES = ['approved', 'denied', 'dismissed'] as const;
export type ApprovalDecisionStatus = (typeof APPROVAL_DECISION_STATUSES)[number];

export const APPROVAL_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export type ApprovalPriority = (typeof APPROVAL_PRIORITIES)[number];

export const APPROVAL_SUBJECT_KINDS = [
  'budget-policy',
  'extension',
  'planner',
  'company',
  'employee',
  'runtime-profile',
  'routine',
  'deliverable',
  'artifact',
  /** C4 (audit 2026-05-07) — `pending_delegations` row id. */
  'pending-delegation',
] as const;
export type ApprovalSubjectKind = (typeof APPROVAL_SUBJECT_KINDS)[number];

export interface ApprovalItem {
  id: string;
  companyId: string;
  kind: ApprovalItemKind;
  status: ApprovalItemStatus;
  priority: ApprovalPriority;
  requestedByOperatorId: string | null;
  requestedByEmployeeId: string | null;
  subjectRefKind: ApprovalSubjectKind;
  subjectRefId: string;
  summary: string;
  payload: Record<string, unknown> | null;
  createdAt: number;
  resolvedAt: number | null;
  latestDecision?: ApprovalDecision | null;
}

export interface ApprovalDecision {
  id: string;
  companyId: string;
  approvalKind: ApprovalItemKind;
  approvalRefId: string;
  decision: ApprovalDecisionStatus;
  decidedByOperatorId: string | null;
  rationale: string | null;
  payload: Record<string, unknown> | null;
  createdAt: number;
}
