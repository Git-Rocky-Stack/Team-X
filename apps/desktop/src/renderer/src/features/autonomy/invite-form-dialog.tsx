import {
  FEATURE_MATURITY,
  type OperatorMembershipRole,
  type SharedOperatorAuthMode,
} from '@team-x/shared-types';
import { useState } from 'react';

import { AUTH_MODE_LABELS, ROLE_DESCRIPTIONS } from './access-labels.js';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useCreateOperatorInvite } from '@/hooks/use-operators.js';

const ROLES: readonly { value: OperatorMembershipRole; label: string }[] = [
  { value: 'operator', label: 'Operator' },
  { value: 'reviewer', label: 'Reviewer' },
  { value: 'admin', label: 'Admin' },
];

const AUTH_MODES: readonly { value: SharedOperatorAuthMode; label: string }[] = [
  { value: 'invited', label: AUTH_MODE_LABELS.invited },
  { value: 'cloud', label: AUTH_MODE_LABELS.cloud },
];

interface InviteDraft {
  email: string;
  displayName: string;
  authMode: SharedOperatorAuthMode;
  role: OperatorMembershipRole;
  note: string;
}

export function InviteFormDialog({
  companyId,
  onClose,
}: { companyId: string; onClose: () => void }) {
  const [draft, setDraft] = useState<InviteDraft>({
    email: '',
    displayName: '',
    authMode: 'invited',
    role: 'operator',
    note: '',
  });
  const invite = useCreateOperatorInvite(companyId);
  const patch = (change: Partial<InviteDraft>) =>
    setDraft((current) => ({ ...current, ...change }));

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Invite operator"
      description={FEATURE_MATURITY.operatorInvites.summary}
      submitLabel="Create Invite"
      pendingLabel="Creating…"
      pending={invite.isPending}
      canSubmit={draft.email.trim() !== ''}
      onSubmit={() =>
        invite.mutate(
          {
            companyId,
            email: draft.email.trim(),
            displayName: draft.displayName.trim() || undefined,
            authMode: draft.authMode,
            role: draft.role,
            note: draft.note.trim() || undefined,
          },
          { onSuccess: onClose },
        )
      }
      error={invite.error}
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Email" htmlFor="invite-email">
          <Input
            id="invite-email"
            type="email"
            value={draft.email}
            onChange={(event) => patch({ email: event.target.value })}
            required
          />
        </Field>
        <Field label="Name" htmlFor="invite-name">
          <Input
            id="invite-name"
            value={draft.displayName}
            onChange={(event) => patch({ displayName: event.target.value })}
            placeholder="Optional"
          />
        </Field>
      </div>
      <RadioPads<OperatorMembershipRole>
        label="Role"
        options={ROLES}
        value={draft.role}
        onChange={(role) => patch({ role })}
        hint={ROLE_DESCRIPTIONS[draft.role]}
      />
      <RadioPads<SharedOperatorAuthMode>
        label="Signs in as"
        options={AUTH_MODES}
        value={draft.authMode}
        onChange={(authMode) => patch({ authMode })}
        hint={draft.authMode === 'cloud' ? FEATURE_MATURITY.sharedCloudIdentity.summary : undefined}
      />
      <Field label="Note" htmlFor="invite-note">
        <Textarea
          id="invite-note"
          value={draft.note}
          onChange={(event) => patch({ note: event.target.value })}
          placeholder="Optional. Why they are joining."
          rows={3}
        />
      </Field>
    </FormDialog>
  );
}
