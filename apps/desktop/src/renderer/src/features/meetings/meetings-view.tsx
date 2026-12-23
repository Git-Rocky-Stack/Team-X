import type { Employee, Meeting } from '@team-x/shared-types';
import { useState } from 'react';

import { CallMeetingDialog } from './call-meeting-dialog.js';
import { MeetingDetailPanel } from './meeting-detail.js';

import { Lamp, Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useMeetingEventSync, useMeetings } from '@/hooks/use-meetings.js';
import { formatDateTime, plural } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

interface MeetingsViewProps {
  companyId: string | null;
  employees: Employee[];
}

function MeetingRow({ meeting }: { meeting: Meeting }) {
  const setActiveMeetingId = useAppStore((s) => s.setActiveMeetingId);
  const selected = useAppStore((s) => s.activeMeetingId === meeting.id);
  const live = meeting.status === 'active';

  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={() => setActiveMeetingId(meeting.id)}
      className={cn('display-row', selected && 'display-row-active')}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-strong">
          {meeting.agenda || 'Untitled meeting'}
        </span>
        <span className="block text-caption text-muted-foreground">
          {plural(meeting.attendees.length, 'attendee')}, started{' '}
          {formatDateTime(meeting.startedAt)}
        </span>
      </span>
      {live ? <Lamp label="Live" tone="live" /> : null}
    </button>
  );
}

function MeetingGroup({ label, meetings }: { label: string; meetings: Meeting[] }) {
  if (meetings.length === 0) return null;
  return (
    <Plate title={label} note={String(meetings.length)}>
      <div className="glass divide-y divide-hairline">
        {meetings.map((meeting) => (
          <MeetingRow key={meeting.id} meeting={meeting} />
        ))}
      </div>
    </Plate>
  );
}

export function MeetingsView({ companyId, employees }: MeetingsViewProps) {
  const { data: meetings = [], isLoading, isError, refetch } = useMeetings(companyId);
  useMeetingEventSync(companyId);
  const activeMeetingId = useAppStore((s) => s.activeMeetingId);
  const setActiveMeetingId = useAppStore((s) => s.setActiveMeetingId);
  const [callOpen, setCallOpen] = useState(false);

  return (
    <div className="rack">
      <ViewHeader
        title="Meetings"
        description="Put several employees in one conversation. Minutes are written when it ends."
        actions={
          <Button size="xs" onClick={() => setCallOpen(true)} disabled={!companyId}>
            Call Meeting
          </Button>
        }
      />
      {isLoading ? (
        <ViewState state="loading" title="Loading meetings" />
      ) : isError ? (
        <ViewState
          state="error"
          title="Meetings could not be loaded"
          action={
            <Button size="xs" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      ) : meetings.length === 0 ? (
        <ViewState
          state="empty"
          title="No meetings yet"
          description="Call one to agree on something with several employees at once."
        />
      ) : (
        <>
          <MeetingGroup
            label="In progress"
            meetings={meetings.filter((m) => m.status === 'active')}
          />
          <MeetingGroup label="Ended" meetings={meetings.filter((m) => m.status !== 'active')} />
        </>
      )}

      <DetailSheet
        open={activeMeetingId !== null}
        onClose={() => setActiveMeetingId(null)}
        label="Meeting"
        description="Attendees, discussion and minutes for one meeting."
      >
        {activeMeetingId ? (
          <MeetingDetailPanel
            key={activeMeetingId}
            meetingId={activeMeetingId}
            employees={employees}
          />
        ) : null}
      </DetailSheet>

      {companyId && (
        <CallMeetingDialog
          companyId={companyId}
          employees={employees}
          open={callOpen}
          onClose={() => setCallOpen(false)}
          onCreated={(id) => setActiveMeetingId(id)}
        />
      )}
    </div>
  );
}
