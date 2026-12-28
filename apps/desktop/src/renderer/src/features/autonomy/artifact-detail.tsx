import type { ArtifactRecord } from '@team-x/shared-types';

import { artifactBody, artifactSourceLabel, artifactTitle, previewFacts } from './artifact-text.js';
import { useOpenTicket } from './use-open-ticket.js';

import {
  DetailBody,
  type DetailFact,
  DetailFacts,
  DetailHeader,
  Lamp,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { RichText } from '@/components/ui/rich-text.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { useRoutines } from '@/hooks/use-routines.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { formatDateTime } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

interface ArtifactDetailProps {
  artifact: ArtifactRecord;
  onClose: () => void;
}

export function ArtifactDetail({ artifact, onClose }: ArtifactDetailProps) {
  const { companyId, ticketId, fileId, createdByEmployeeId, createdByRoutineId } = artifact;
  const { data: employees = [] } = useEveryEmployee(companyId);
  const { data: routines = [] } = useRoutines(companyId);
  const { data: tickets = [] } = useTickets(companyId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const openTicket = useOpenTicket();
  const body = artifactBody(artifact);

  const origins: DetailFact[] = [];
  if (createdByRoutineId) {
    const routine = routines.find((entry) => entry.id === createdByRoutineId);
    origins.push({ label: 'Routine', value: routine?.name ?? 'Deleted routine' });
  }
  if (createdByEmployeeId) {
    const employee = employees.find((entry) => entry.id === createdByEmployeeId);
    origins.push({ label: 'Employee', value: employee?.name ?? 'Former employee' });
  }
  if (ticketId) {
    const ticket = tickets.find((entry) => entry.id === ticketId);
    origins.push({ label: 'Ticket', value: ticket?.title ?? 'Deleted ticket' });
  }

  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={artifactTitle(artifact)}
        onClose={onClose}
        meta={
          artifact.status === 'pending' ? <Lamp label="Not published yet" tone="hold" /> : undefined
        }
        actions={
          ticketId ? (
            <Button size="xs" variant="outline" onClick={() => openTicket(ticketId)}>
              Open Ticket
            </Button>
          ) : fileId ? (
            <Button size="xs" variant="outline" onClick={() => setActiveView('files')}>
              Open Files
            </Button>
          ) : null
        }
      />
      <DetailBody>
        {body ? <RichText className="text-body">{body}</RichText> : null}
        <DetailFacts
          facts={[
            { label: 'Source', value: artifactSourceLabel(artifact.sourceKind) },
            ...origins,
            ...previewFacts(artifact.preview),
            { label: 'Recorded', value: formatDateTime(artifact.createdAt) },
          ]}
        />
      </DetailBody>
    </div>
  );
}
