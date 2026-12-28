import { FEATURE_MATURITY } from '@team-x/shared-types';

import { LINK_STATES } from './access-labels.js';
import { LoadError } from './load-error.js';

import {
  DetailFacts,
  Lamp,
  MaturityBadge,
  Plate,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useCloudWorkspaceLink,
  useLinkWorkspace,
  useReconnectWorkspace,
  useUnlinkWorkspace,
} from '@/hooks/use-cloud-link.js';
import { formatDateTime } from '@/lib/format.js';

export function CloudLinkPanel({ companyId }: { companyId: string }) {
  const link = useCloudWorkspaceLink(companyId);
  const connect = useLinkWorkspace(companyId);
  const reconnect = useReconnectWorkspace(companyId);
  const unlink = useUnlinkWorkspace(companyId);
  const busy = connect.isPending || reconnect.isPending || unlink.isPending;

  function body() {
    if (link.isLoading) return <SubviewState state="loading" title="Loading the link" />;
    if (!link.data) {
      return (
        <LoadError
          inPlate
          title="The link could not be loaded"
          error={link.error}
          onRetry={() => void link.refetch()}
        />
      );
    }
    const { state, isLinked, canLink, canUnlink, cloudWorkspaceId, deviceId, lastSyncAt } =
      link.data;
    const lamp = LINK_STATES[state];
    return (
      <>
        <p className="max-w-[72ch] text-body-sm text-muted-foreground">
          {FEATURE_MATURITY.cloudWorkspaceLink.summary}
        </p>
        <Lamp label={lamp.label} tone={lamp.tone} />
        {cloudWorkspaceId ? (
          <DetailFacts
            facts={[
              { label: 'Workspace id', value: cloudWorkspaceId },
              { label: 'Device id', value: deviceId },
              { label: 'Last sync', value: formatDateTime(lastSyncAt, 'Never') },
            ]}
          />
        ) : null}
        <FormError
          error={connect.error ?? reconnect.error ?? unlink.error ?? link.data.lastSyncError}
        />
        <div className="flex flex-wrap gap-2">
          {canLink ? (
            <Button size="xs" variant="outline" disabled={busy} onClick={() => connect.mutate()}>
              {connect.isPending ? 'Linking…' : 'Link Workspace'}
            </Button>
          ) : null}
          {isLinked ? (
            <Button size="xs" variant="outline" disabled={busy} onClick={() => reconnect.mutate()}>
              {reconnect.isPending ? 'Reconnecting…' : 'Reconnect'}
            </Button>
          ) : null}
          {canUnlink ? (
            <Button size="xs" variant="outline" disabled={busy} onClick={() => unlink.mutate()}>
              {unlink.isPending ? 'Unlinking…' : 'Unlink'}
            </Button>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <Plate
      title="Cloud link"
      action={<MaturityBadge feature="cloudWorkspaceLink" />}
      bodyClassName="space-y-4"
      data-cloud-link-card=""
    >
      {body()}
    </Plate>
  );
}
