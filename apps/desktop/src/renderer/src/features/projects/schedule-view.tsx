import type { Employee, Goal, Project, ScheduleItem, Ticket } from '@team-x/shared-types';
import { useState } from 'react';

import { ScheduleDialog } from './schedule-dialog.js';
import { ScheduleItemPanel } from './schedule-item-panel.js';
import {
  type ScheduleDay,
  addDays,
  entryLabel,
  isOverdue,
  isWholeDay,
  planWeek,
  startOfWeek,
} from './schedule-model.js';

import { Lamp, Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useScheduleItems } from '@/hooks/use-schedule.js';
import { formatDate, formatDateTime, formatTime, plural } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { PRIORITIES, isRaisedPriority, workLabel } from '@/lib/work-labels.js';
import { useAppStore } from '@/store/app-store.js';

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

interface ScheduleViewProps {
  companyId: string | null;
  employees: Employee[];
  tickets: Ticket[];
  projects: Project[];
  goals: Goal[];
}

/** The week on screen, with what it missed above it and what follows below. */
export function ScheduleView({
  companyId,
  employees,
  tickets,
  projects,
  goals,
}: ScheduleViewProps) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(Date.now()));
  const [createOpen, setCreateOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const openLinked = useOpenLinked();
  const { data: items = [], isLoading, isError, refetch } = useScheduleItems(companyId);

  const week = planWeek(items, weekStart, Date.now());
  const active = items.find((item) => item.id === activeId) ?? null;
  const assigneeName = (item: ScheduleItem) =>
    employees.find((employee) => employee.id === item.assigneeId)?.name ?? null;

  function linkedTo(item: ScheduleItem) {
    const find = (kind: 'ticket' | 'project' | 'goal', id: string | null, list: Titled[]) => {
      const target = id ? list.find((entry) => entry.id === id) : undefined;
      return target ? { kind, title: target.title, open: () => openLinked(kind, target.id) } : null;
    };
    return (
      find('ticket', item.ticketId, tickets) ??
      find('project', item.projectId, projects) ??
      find('goal', item.goalId, goals)
    );
  }

  function body() {
    if (isLoading) return <ViewState state="loading" title="Loading schedule" />;
    if (isError) {
      return (
        <ViewState
          state="error"
          title="The schedule could not be loaded"
          action={
            <Button size="xs" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      );
    }
    return (
      <>
        <EntryList
          title="Overdue"
          items={week.overdue}
          assigneeName={assigneeName}
          onOpen={setActiveId}
        />
        <Plate bodyClassName="flex flex-col overflow-x-auto">
          <ol className="glass grid min-h-64 min-w-[824px] flex-1 grid-cols-7 divide-x divide-hairline">
            {week.days.map((day) => (
              <DayColumn key={day.start} day={day} onOpen={setActiveId} />
            ))}
          </ol>
        </Plate>
        <EntryList
          title="After this week"
          items={week.later}
          assigneeName={assigneeName}
          onOpen={setActiveId}
        />
      </>
    );
  }

  return (
    <div className="rack">
      <ViewHeader
        title="Schedule"
        description={`${dayFormat.format(weekStart)} to ${dayFormat.format(addDays(weekStart, 6))}. Due dates of tickets, projects and goals appear here too.`}
        actions={
          <>
            <Button
              size="xs"
              variant="outline"
              aria-label="Previous week"
              onClick={() => setWeekStart((current) => addDays(current, -7))}
            >
              Previous
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => setWeekStart(startOfWeek(Date.now()))}
            >
              Today
            </Button>
            <Button
              size="xs"
              variant="outline"
              aria-label="Next week"
              onClick={() => setWeekStart((current) => addDays(current, 7))}
            >
              Next
            </Button>
            <Button size="xs" onClick={() => setCreateOpen(true)} disabled={!companyId}>
              Schedule Work
            </Button>
          </>
        }
      />
      {body()}

      <DetailSheet
        open={active !== null}
        onClose={() => setActiveId(null)}
        label="Schedule entry"
        description="Time, assignee and linked work for one schedule entry."
      >
        {active ? (
          <ScheduleItemPanel
            key={active.id}
            item={active}
            employees={employees}
            linked={linkedTo(active)}
            onClose={() => setActiveId(null)}
          />
        ) : null}
      </DetailSheet>

      <ScheduleDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        companyId={companyId}
        employees={employees}
        tickets={tickets}
        projects={projects}
        goals={goals}
      />
    </div>
  );
}

const whenLabel = (item: ScheduleItem) =>
  isWholeDay(item) ? formatDate(item.startsAt) : formatDateTime(item.startsAt);

type Titled = { id: string; title: string };

function useOpenLinked() {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setActiveTicketId = useAppStore((s) => s.setActiveTicketId);
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId);
  const setActiveGoalId = useAppStore((s) => s.setActiveGoalId);
  const setProjectsSubview = useAppStore((s) => s.setProjectsSubview);

  return (kind: 'ticket' | 'project' | 'goal', id: string) => {
    if (kind === 'ticket') {
      setActiveView('tickets');
      setActiveTicketId(id);
    } else if (kind === 'project') {
      setProjectsSubview('kanban');
      setActiveProjectId(id);
    } else {
      setProjectsSubview('goals');
      setActiveGoalId(id);
    }
  };
}

function DayColumn({ day, onOpen }: { day: ScheduleDay; onOpen: (id: string) => void }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 p-2" aria-current={day.isToday ? 'date' : undefined}>
      <h2
        className={cn(
          'px-1 pb-1 text-silk',
          day.isToday ? 'glow text-foreground' : 'text-muted-foreground',
        )}
      >
        {day.isToday ? 'Today' : dayFormat.format(day.start)}
      </h2>
      {day.items.map((item) => {
        const done = item.status === 'completed';
        const overdue = isOverdue(item, Date.now());
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpen(item.id)}
            aria-label={`${item.title}, ${entryLabel(item)}, ${whenLabel(item)}${done ? ', done' : overdue ? ', overdue' : ''}`}
            className="pad flex flex-col gap-1 p-2 text-left"
          >
            <span className="text-caption text-muted-foreground">
              {isWholeDay(item) ? entryLabel(item) : formatTime(item.startsAt)}
            </span>
            <span
              className={cn(
                'line-clamp-3 break-words text-caption',
                done ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              {item.title}
            </span>
            {done ? <Lamp label="Done" tone="go" /> : null}
            {overdue ? <Lamp label="Overdue" tone="fault" /> : null}
            {!done && !overdue && isRaisedPriority(item.priority) ? (
              <Lamp {...workLabel(PRIORITIES, item.priority)} />
            ) : null}
          </button>
        );
      })}
    </li>
  );
}

interface EntryListProps {
  title: string;
  items: ScheduleItem[];
  assigneeName: (item: ScheduleItem) => string | null;
  onOpen: (id: string) => void;
}

function EntryList({ title, items, assigneeName, onOpen }: EntryListProps) {
  if (items.length === 0) return null;
  return (
    <Plate title={title} note={plural(items.length, 'entry', 'entries')}>
      <div className="glass divide-y divide-hairline">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="display-row"
            onClick={() => onOpen(item.id)}
          >
            <span className="w-40 shrink-0 text-code-sm text-muted-foreground">
              {whenLabel(item)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body-sm">{item.title}</span>
              <span className="block truncate text-caption text-muted-foreground">
                {[entryLabel(item), assigneeName(item)].filter(Boolean).join(', ')}
              </span>
            </span>
            {isRaisedPriority(item.priority) ? (
              <Lamp {...workLabel(PRIORITIES, item.priority)} />
            ) : null}
          </button>
        ))}
      </div>
    </Plate>
  );
}
