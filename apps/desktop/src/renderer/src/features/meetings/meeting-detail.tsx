import type { Employee } from '@team-x/shared-types';

import {
  DetailBody,
  DetailFooter,
  DetailHeader,
  DetailSection,
  Lamp,
  Message,
  MessageComposer,
  MessageNote,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { RichText } from '@/components/ui/rich-text.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { useEndMeeting, useInterjectMeeting, useMeetingDetail } from '@/hooks/use-meetings.js';
import { actorLabel } from '@/lib/actor-label.js';
import { formatDateTime, plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

interface MeetingDetailPanelProps {
  meetingId: string;
  employees: Employee[];
}

/** One meeting, live or ended, for the drawer. */
export function MeetingDetailPanel({ meetingId, employees }: MeetingDetailPanelProps) {
  const { data: detail, isError, refetch } = useMeetingDetail(meetingId);
  const { data: everyone = employees } = useEveryEmployee(detail?.companyId ?? null);
  const endMeeting = useEndMeeting();
  const interject = useInterjectMeeting();
  const setActiveMeetingId = useAppStore((s) => s.setActiveMeetingId);
  const close = () => setActiveMeetingId(null);

  if (!detail) {
    return (
      <section className="flex min-h-0 flex-1 flex-col" data-meeting-detail="">
        <DetailHeader title="Meeting" onClose={close} />
        {isError ? (
          <SubviewState
            state="error"
            title="This meeting could not be loaded"
            action={
              <Button size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          <SubviewState state="loading" title="Loading meeting" />
        )}
      </section>
    );
  }

  const live = detail.status === 'active';
  // The chair may have been let go since, so they are named from the meeting itself.
  const speakers = detail.chair ? [...everyone, detail.chair] : everyone;

  return (
    <section className="flex min-h-0 flex-1 flex-col" data-meeting-detail="">
      <DetailHeader
        title={detail.agenda || 'Untitled meeting'}
        onClose={close}
        meta={
          <>
            <Lamp label={live ? 'Live' : 'Ended'} tone={live ? 'live' : 'off'} />
            <span>
              {plural(detail.attendees.length, 'attendee')}
              {detail.chair ? `, chaired by ${detail.chair.name}` : ''}
            </span>
          </>
        }
        actions={
          live ? (
            <ConfirmButton
              label="End Meeting"
              confirmLabel="End and write minutes"
              pendingLabel="Ending…"
              pending={endMeeting.isPending}
              onConfirm={() => endMeeting.mutate(meetingId)}
            />
          ) : undefined
        }
      />
      <DetailBody>
        <FormError error={endMeeting.error} />
        {!live && detail.minutesMd ? (
          <DetailSection title="Minutes">
            <div data-meeting-minutes="">
              <RichText className="text-body">{detail.minutesMd}</RichText>
            </div>
          </DetailSection>
        ) : null}
        <DetailSection title="Discussion">
          {detail.messages.length === 0 ? (
            <p className="text-caption text-muted-foreground">Nothing said yet.</p>
          ) : (
            <div className="space-y-3" data-meeting-messages="">
              {detail.messages.map((message) =>
                message.authorKind === 'system' ? (
                  <MessageNote key={message.id}>{message.content}</MessageNote>
                ) : (
                  <Message
                    key={message.id}
                    mine={message.authorKind === 'user'}
                    author={actorLabel(
                      { id: message.authorId, kind: message.authorKind },
                      speakers,
                      'Former employee',
                    )}
                  >
                    {message.content}
                  </Message>
                ),
              )}
            </div>
          )}
        </DetailSection>
      </DetailBody>
      {live ? (
        <MessageComposer
          label="Interject in the meeting"
          submitLabel="Interject"
          pending={interject.isPending}
          error={interject.error}
          onSend={(content, sent) => interject.mutate({ meetingId, content }, { onSuccess: sent })}
        />
      ) : (
        <DetailFooter>
          <p className="text-caption text-muted-foreground">
            {detail.endedAt ? `Ended ${formatDateTime(detail.endedAt)}.` : 'This meeting is over.'}
          </p>
        </DetailFooter>
      )}
    </section>
  );
}
