import { AUTH_MODE_LABELS, READINESS_STATES } from './access-labels.js';
import { LoadError } from './load-error.js';

import { DetailFacts, Lamp, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useSharingReadiness } from '@/hooks/use-operators.js';
import { formatDateTime } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

/** Whether the workspace can be handed to someone else, and what still stands in the way. */
export function SharingPanel({ companyId }: { companyId: string }) {
  const sharing = useSharingReadiness(companyId);
  const openSettingsSection = useAppStore((state) => state.openSettingsSection);

  function body() {
    if (sharing.isLoading) return <SubviewState state="loading" title="Loading sharing" />;
    if (!sharing.data) {
      return (
        <LoadError
          inPlate
          title="Sharing could not be loaded"
          error={sharing.error}
          onRetry={() => void sharing.refetch()}
        />
      );
    }
    const { configuredMode, effectiveMode, missingRequirements, lastExportedAt } = sharing.data;
    return (
      <>
        <DetailFacts
          facts={[
            { label: 'Operators', value: AUTH_MODE_LABELS[configuredMode] },
            ...(effectiveMode === configuredMode
              ? []
              : [{ label: 'In effect', value: AUTH_MODE_LABELS[effectiveMode] }]),
            { label: 'Last export', value: formatDateTime(lastExportedAt, 'Never') },
          ]}
        />
        {missingRequirements.length > 0 ? (
          <div className="space-y-1 text-body-sm">
            {missingRequirements.map((requirement) => (
              <p key={requirement}>{requirement}</p>
            ))}
          </div>
        ) : null}
        <Button size="xs" variant="outline" onClick={() => openSettingsSection('portability')}>
          Open Portability
        </Button>
      </>
    );
  }

  const readiness = sharing.data ? READINESS_STATES[sharing.data.readiness] : null;
  return (
    <Plate
      title="Sharing"
      action={readiness ? <Lamp label={readiness.label} tone={readiness.tone} /> : undefined}
      bodyClassName="space-y-4"
    >
      {body()}
    </Plate>
  );
}
