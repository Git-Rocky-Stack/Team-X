import type { OperatorInvite } from '@team-x/shared-types';

import { AUTH_MODE_LABELS, INVITE_STATES } from './access-labels.js';
import { LoadError } from './load-error.js';

import { Lamp, MaturityBadge, Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useAcceptOperatorInvite,
  useOperatorInvites,
  useRevokeOperatorInvite,
} from '@/hooks/use-operators.js';
import { formatRelative, humanize } from '@/lib/format.js';

function InviteRow({ invite }: { invite: OperatorInvite }) {
  // One pair of mutations per row, so a failure shows on the invite it concerns.
  const accept = useAcceptOperatorInvite(invite.companyId);
  const revoke = useRevokeOperatorInvite(invite.companyId);
  const busy = accept.isPending || revoke.isPending;
  const state = INVITE_STATES[invite.status];
  const name = invite.displayName?.trim();
  const role = humanize(invite.role);
  return (
    <div className="display-row py-3" data-operator-invite={invite.id}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-strong">{name || invite.email}</p>
        <p className="truncate text-caption text-muted-foreground">
          {name ? `${invite.email}, ${role.toLowerCase()}` : role},{' '}
          {AUTH_MODE_LABELS[invite.authMode].toLowerCase()}, created{' '}
          {formatRelative(invite.createdAt).toLowerCase()}
        </p>
        {invite.note ? <p className="break-words text-caption">{invite.note}</p> : null}
        <FormError error={accept.error ?? revoke.error} />
      </div>
      {invite.status === 'pending' ? (
        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => accept.mutate({ inviteId: invite.id })}
          >
            {accept.isPending ? 'Accepting…' : 'Accept Here'}
          </Button>
          <ConfirmButton
            label="Revoke"
            confirmLabel="Revoke invite"
            pendingLabel="Revoking…"
            pending={busy}
            onConfirm={() => revoke.mutate({ inviteId: invite.id })}
          />
        </div>
      ) : (
        <Lamp label={state.label} tone={state.tone} />
      )}
    </div>
  );
}

/** Invites on record. Takes no room until there is one: Invite Operator sits on the plate above. */
export function InvitesPanel({ companyId }: { companyId: string }) {
  const invites = useOperatorInvites(companyId);
  if (invites.isLoading) return null;
  if (!invites.data) {
    return (
      <LoadError
        title="Invites could not be loaded"
        error={invites.error}
        onRetry={() => void invites.refetch()}
      />
    );
  }
  if (invites.data.length === 0) return null;
  return (
    <Plate
      title="Invites"
      note={String(invites.data.length)}
      action={<MaturityBadge feature="operatorInvites" />}
      data-operator-invites=""
    >
      <div className="glass divide-y divide-hairline">
        {invites.data.map((invite) => (
          <InviteRow key={invite.id} invite={invite} />
        ))}
      </div>
    </Plate>
  );
}
