import type { ProviderConfig, RuntimeProfileSummary } from '@team-x/shared-types';
import { useId } from 'react';

import { runtimeFacts, runtimeStatus, validationFacts } from './runtime-profile-facts.js';

import {
  DetailBody,
  DetailFacts,
  DetailHeader,
  DetailSection,
  Lamp,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { Switch } from '@/components/ui/switch.js';
import {
  useDeleteRuntimeProfile,
  useUpdateRuntimeProfile,
  useValidateRuntimeProfile,
} from '@/hooks/use-runtime-profiles.js';

interface RuntimeProfileDetailProps {
  profile: RuntimeProfileSummary;
  providers: readonly ProviderConfig[];
  onEdit: () => void;
  onClose: () => void;
}

export function RuntimeProfileDetail({
  profile,
  providers,
  onEdit,
  onClose,
}: RuntimeProfileDetailProps) {
  const switchId = useId();
  const { companyId } = profile;
  const update = useUpdateRuntimeProfile(companyId);
  const remove = useDeleteRuntimeProfile(companyId);
  const validate = useValidateRuntimeProfile(companyId);
  const status = runtimeStatus(profile);

  return (
    <div className="flex h-full flex-col" data-runtime-adapter-diagnostics={profile.id}>
      <DetailHeader
        title={profile.name}
        onClose={onClose}
        meta={<Lamp label={status.label} tone={status.tone} />}
        actions={
          <>
            <Button
              size="xs"
              disabled={validate.isPending}
              onClick={() => validate.mutate({ companyId, profileId: profile.id })}
            >
              {validate.isPending ? 'Checking…' : 'Check Now'}
            </Button>
            <Button size="xs" variant="outline" onClick={onEdit}>
              Edit
            </Button>
            <ConfirmButton
              label="Delete"
              confirmLabel="Delete runtime"
              pendingLabel="Deleting…"
              pending={remove.isPending}
              onConfirm={() => remove.mutate(profile.id, { onSuccess: onClose })}
            />
          </>
        }
      />
      <DetailBody>
        <FormError error={validate.error ?? remove.error} />
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={switchId} className="text-body-sm">
              Available for work
            </label>
            <Switch
              id={switchId}
              checked={profile.enabled}
              disabled={update.isPending}
              onCheckedChange={(enabled) => update.mutate({ profileId: profile.id, enabled })}
            />
          </div>
          <FormError error={update.error} />
        </div>
        <DetailFacts facts={runtimeFacts(profile, providers)} />
        {profile.lastHealthMessage || validate.data ? (
          <DetailSection title="Last check">
            {profile.lastHealthMessage ? (
              <p className="break-words text-body">{profile.lastHealthMessage}</p>
            ) : null}
            {validate.data ? (
              <div data-runtime-validation-result={profile.id}>
                <DetailFacts facts={validationFacts(profile, validate.data)} />
              </div>
            ) : null}
          </DetailSection>
        ) : null}
      </DetailBody>
    </div>
  );
}
