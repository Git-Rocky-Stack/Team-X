import type { RuntimeProfileSummary } from '@team-x/shared-types';
import { useState } from 'react';

import { LoadError } from './load-error.js';
import { runtimeKindLabel } from './runtime-labels.js';
import { RuntimeProfileDetail } from './runtime-profile-detail.js';
import { runtimeStatus } from './runtime-profile-facts.js';
import { RuntimeProfileFormDialog } from './runtime-profile-form-dialog.js';

import { Lamp, Plate, SubviewState, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useProviders } from '@/hooks/use-providers.js';
import { useRuntimeProfiles } from '@/hooks/use-runtime-profiles.js';
import { plural } from '@/lib/format.js';

function ProfileRow({ profile, onOpen }: { profile: RuntimeProfileSummary; onOpen: () => void }) {
  const status = runtimeStatus(profile);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="display-row py-3"
      data-runtime-profile-card={profile.id}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-strong">{profile.name}</span>
        <span className="block text-caption text-muted-foreground">
          {runtimeKindLabel(profile.kind)},{' '}
          {profile.boundEmployeeCount > 0
            ? `used by ${plural(profile.boundEmployeeCount, 'employee')}`
            : 'not used yet'}
        </span>
      </span>
      <Lamp label={status.label} tone={status.tone} />
    </button>
  );
}

export function RuntimeProfilesPanel({ companyId }: { companyId: string }) {
  const profiles = useRuntimeProfiles(companyId);
  const { data: providers = [] } = useProviders();
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ profile: RuntimeProfileSummary | null } | null>(null);

  if (profiles.isLoading) return <ViewState state="loading" title="Loading runtimes" />;
  if (!profiles.data) {
    return (
      <LoadError
        title="Runtimes could not be loaded"
        error={profiles.error}
        onRetry={() => void profiles.refetch()}
      />
    );
  }

  const open = profiles.data.find((profile) => profile.id === openId) ?? null;

  return (
    <Plate
      title="Profiles"
      note={profiles.data.length > 0 ? String(profiles.data.length) : undefined}
      action={
        <Button size="xs" onClick={() => setForm({ profile: null })}>
          Create Runtime
        </Button>
      }
      data-runtime-profiles-panel=""
    >
      {profiles.data.length === 0 ? (
        <SubviewState
          state="empty"
          title="No runtimes yet"
          description="Everyone runs inside Team-X on the workspace providers until you create one."
        />
      ) : (
        <div className="glass divide-y divide-hairline">
          {profiles.data.map((profile) => (
            <ProfileRow key={profile.id} profile={profile} onOpen={() => setOpenId(profile.id)} />
          ))}
        </div>
      )}

      <DetailSheet
        open={open !== null}
        onClose={() => setOpenId(null)}
        label="Runtime"
        description="Setup and health of one runtime."
      >
        {open ? (
          <RuntimeProfileDetail
            profile={open}
            providers={providers}
            onEdit={() => {
              setOpenId(null);
              setForm({ profile: open });
            }}
            onClose={() => setOpenId(null)}
          />
        ) : null}
      </DetailSheet>

      {form ? (
        <RuntimeProfileFormDialog
          profile={form.profile}
          companyId={companyId}
          providers={providers}
          onClose={() => setForm(null)}
        />
      ) : null}
    </Plate>
  );
}
