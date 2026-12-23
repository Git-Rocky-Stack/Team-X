import type { DashboardEvent, Employee } from '@team-x/shared-types';
import { useCallback, useRef } from 'react';

import { describeEvent } from './timeline-events.js';

import { Lamp, Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { useTimelineEvents } from '@/hooks/use-events.js';
import { formatDate, formatTime, plural } from '@/lib/format.js';

/** Heading for one day of events. */
function dayLabel(ts: number): string {
  const day = new Date(ts).toDateString();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === new Date().toDateString()) return 'Today';
  if (day === yesterday.toDateString()) return 'Yesterday';
  return formatDate(ts);
}

interface TimelineRowProps {
  event: DashboardEvent;
  employees: Employee[];
}

function TimelineRow({ event, employees }: TimelineRowProps) {
  const { actor, action, lamp } = describeEvent(event, employees);
  return (
    <li className="display-row">
      <time
        dateTime={new Date(event.createdAt).toISOString()}
        className="w-24 shrink-0 text-code-sm tabular-nums text-muted-foreground"
      >
        {formatTime(event.createdAt, { seconds: true })}
      </time>
      <span className="w-40 shrink-0 truncate text-body-sm">{actor}</span>
      <span className="min-w-0 flex-1 text-body-sm text-muted-foreground">{action}</span>
      {lamp ? <Lamp label={lamp.label} tone={lamp.tone} /> : null}
    </li>
  );
}

interface TimelineViewProps {
  companyId: string | null;
  employees: Employee[];
}

export function TimelineView({ companyId, employees }: TimelineViewProps) {
  const { events, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading, isError, refetch } =
    useTimelineEvents(companyId);
  const { data: everyone = employees } = useEveryEmployee(companyId);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const loadMoreRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (observerRef.current) observerRef.current.disconnect();
      if (!node) return;
      observerRef.current = new IntersectionObserver((entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      });
      observerRef.current.observe(node);
    },
    [fetchNextPage, hasNextPage, isFetchingNextPage],
  );

  // Group by date
  const groups = new Map<string, DashboardEvent[]>();
  for (const event of events) {
    const dateKey = dayLabel(event.createdAt);
    const group = groups.get(dateKey);
    if (group) {
      group.push(event);
    } else {
      groups.set(dateKey, [event]);
    }
  }

  return (
    <div className="rack">
      <ViewHeader title="Timeline" description="Everything the workspace did, newest first." />
      {isLoading ? (
        <ViewState state="loading" title="Loading timeline" />
      ) : isError ? (
        <ViewState
          state="error"
          title="The timeline could not be loaded"
          action={
            <Button size="xs" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      ) : events.length === 0 ? (
        <ViewState
          state="empty"
          title="No activity yet"
          description="Hires, tickets, messages and runs appear here as they happen."
        />
      ) : (
        [...groups.entries()].map(([label, dayEvents]) => (
          <Plate key={label} title={label} note={plural(dayEvents.length, 'event')}>
            <ol className="glass divide-y divide-hairline">
              {dayEvents.map((event) => (
                <TimelineRow key={event.id} event={event} employees={everyone} />
              ))}
            </ol>
          </Plate>
        ))
      )}

      {hasNextPage ? (
        <div ref={loadMoreRef} className="plate flex justify-center py-2">
          <Button
            variant="outline"
            size="xs"
            disabled={isFetchingNextPage}
            onClick={() => fetchNextPage()}
          >
            {isFetchingNextPage ? 'Loading…' : 'Load older events'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
