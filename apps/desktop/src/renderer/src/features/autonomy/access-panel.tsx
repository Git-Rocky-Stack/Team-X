import type { OperatorAccessEntry } from '@team-x/shared-types';
import { useState } from 'react';

import { AUTH_MODE_LABELS, approves, manages } from './access-labels.js';
import { CloudLinkPanel } from './cloud-link-panel.js';
import { InviteFormDialog } from './invite-form-dialog.js';
import { InvitesPanel } from './invites-panel.js';
import { LoadError } from './load-error.js';
import { SharingPanel } from './sharing-panel.js';

import { Glass, Plate, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useOperators } from '@/hooks/use-operators.js';
import { humanize } from '@/lib/format.js';

function OperatorsTable({ entries }: { entries: readonly OperatorAccessEntry[] }) {
  return (
    <Glass className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Operator</th>
            <th>Role</th>
            <th>Signs in</th>
            <th>Approves</th>
            <th>Manages</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(({ operator, membership }) => (
            <tr key={membership.id}>
              <td>
                {operator.displayName}
                {operator.email?.trim() ? (
                  <span className="block text-caption text-muted-foreground">{operator.email}</span>
                ) : null}
              </td>
              <td>{humanize(membership.role)}</td>
              <td>{AUTH_MODE_LABELS[operator.authMode]}</td>
              <td>{approves(membership)}</td>
              <td>{manages(membership)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Glass>
  );
}

export function AccessPanel({ companyId }: { companyId: string }) {
  const operators = useOperators(companyId);
  const [inviting, setInviting] = useState(false);

  if (operators.isLoading) return <ViewState state="loading" title="Loading operators" />;
  if (!operators.data || operators.data.length === 0) {
    return (
      <LoadError
        title="Operators could not be loaded"
        // Every workspace is created with an owner, so an empty list is a fault too.
        error={operators.error ?? 'This workspace has no owner on record.'}
        onRetry={() => void operators.refetch()}
      />
    );
  }

  return (
    <div className="rack">
      <Plate
        title="Operators"
        note={String(operators.data.length)}
        action={
          <Button size="xs" onClick={() => setInviting(true)}>
            Invite Operator
          </Button>
        }
      >
        <OperatorsTable entries={operators.data} />
      </Plate>
      <InvitesPanel companyId={companyId} />
      <div className="rack-row xl:grid-cols-2">
        <SharingPanel companyId={companyId} />
        <CloudLinkPanel companyId={companyId} />
      </div>
      {inviting ? (
        <InviteFormDialog companyId={companyId} onClose={() => setInviting(false)} />
      ) : null}
    </div>
  );
}
