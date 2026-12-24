import type { ApprovalDecisionStatus, ApprovalItem } from '@team-x/shared-types';
import { useState } from 'react';

import { APPROVAL_KIND_LABELS, APPROVAL_STATUSES, type ApprovalText } from './approval-text.js';

import {
  DetailBody,
  DetailFacts,
  DetailFooter,
  DetailHeader,
  DetailSection,
  Lamp,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { RichText } from '@/components/ui/rich-text.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useReviewApproval } from '@/hooks/use-approvals.js';
import { formatDateTime } from '@/lib/format.js';
import { PRIORITIES, workLabel } from '@/lib/work-labels.js';

interface ApprovalDetailProps {
  companyId: string;
  item: ApprovalItem;
  description: ApprovalText;
  onClose: () => void;
}

/** One request and the decision on it. */
export function ApprovalDetail({ companyId, item, description, onClose }: ApprovalDetailProps) {
  const [rationale, setRationale] = useState('');
  const review = useReviewApproval(companyId);
  const status = APPROVAL_STATUSES[item.status];
  const decisionNote = item.latestDecision?.rationale?.trim();

  function decide(decision: ApprovalDecisionStatus) {
    review.mutate(
      {
        companyId,
        itemId: item.id,
        kind: item.kind,
        decision,
        rationale: rationale.trim() || undefined,
      },
      { onSuccess: onClose },
    );
  }

  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={description.title}
        onClose={onClose}
        meta={<Lamp label={status.label} tone={status.tone} />}
      />
      <DetailBody>
        {description.reason ? (
          <RichText className="text-body">{description.reason}</RichText>
        ) : null}
        <DetailFacts
          facts={[
            { label: 'Kind', value: APPROVAL_KIND_LABELS[item.kind] },
            { label: 'Priority', value: workLabel(PRIORITIES, item.priority).label },
            ...description.facts,
            { label: 'Asked', value: formatDateTime(item.createdAt) },
            ...(item.resolvedAt === null
              ? []
              : [
                  {
                    label: item.status === 'expired' ? 'Expired' : 'Decided',
                    value: formatDateTime(item.resolvedAt),
                  },
                ]),
          ]}
        />
        {decisionNote ? (
          <DetailSection title="Reason given">
            <RichText className="text-body">{decisionNote}</RichText>
          </DetailSection>
        ) : null}
        {item.status === 'pending' ? (
          <Field
            label="Reason"
            htmlFor="approval-rationale"
            hint="Optional. Kept with the decision in the audit log."
          >
            <Textarea
              id="approval-rationale"
              value={rationale}
              onChange={(event) => setRationale(event.target.value)}
              rows={4}
            />
          </Field>
        ) : null}
        <FormError error={review.error} />
      </DetailBody>
      {item.status === 'pending' ? (
        <DetailFooter>
          <div className="flex justify-end gap-2">
            {item.kind === 'budget-exception' ? (
              <Button
                size="sm"
                variant="outline"
                disabled={review.isPending}
                onClick={() => decide('dismissed')}
              >
                Dismiss
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={review.isPending}
              onClick={() => decide('denied')}
            >
              Deny
            </Button>
            <Button size="sm" disabled={review.isPending} onClick={() => decide('approved')}>
              Approve
            </Button>
          </div>
        </DetailFooter>
      ) : null}
    </div>
  );
}
