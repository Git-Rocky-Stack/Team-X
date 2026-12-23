import type { AuditEvent, AuditFilter, Employee } from '@team-x/shared-types';
import { useCallback, useMemo, useState } from 'react';

import {
  Glass,
  Lamp,
  LatchPad,
  Plate,
  SubviewState,
  ViewHeader,
  ViewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { describeEvent, eventLabel, parsePayload } from '@/features/audit/event-catalog.js';
import { useAuditEvents, useAuditExport, useAuditStats } from '@/hooks/use-audit.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { OPERATOR_LABEL, SYSTEM_LABEL, actorLabel } from '@/lib/actor-label.js';
import { errorMessage } from '@/lib/errors.js';
import { formatDate, formatTime, plural } from '@/lib/format.js';

const PAGE_SIZE = 50;

/** Event types offered as filters, most frequent first. */
const MAX_TYPE_FILTERS = 12;

const DAY_START = 'T00:00:00';
const DAY_END = 'T23:59:59.999';

/**
 * A date input's value as local time. `new Date('2026-12-23')` alone is UTC
 * midnight, which put part of the chosen day outside the filter.
 */
function localInstant(date: string, time: string): number {
  return new Date(`${date}${time}`).getTime();
}

/** Values of the "Who" filter that are not an employee's id. */
const ANYONE = '';
const OPERATOR = 'operator';
const SYSTEM = 'system';

function actorFilter(who: string): Pick<AuditFilter, 'actorId' | 'actorKinds'> {
  switch (who) {
    case ANYONE:
      return {};
    case OPERATOR:
      return { actorKinds: ['user'] };
    case SYSTEM:
      return { actorKinds: ['system', 'orchestrator', 'provider'] };
    default:
      return { actorId: who };
  }
}

function EventTypeChips({
  allTypes,
  selectedTypes,
  onToggle,
  onClear,
}: {
  allTypes: Array<{ eventType: string; count: number }>;
  selectedTypes: Set<string>;
  onToggle: (type: string) => void;
  onClear: () => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lay its options out as a wrapping row.
    <div role="group" aria-label="Event types" className="flex flex-wrap items-center gap-1">
      {allTypes.slice(0, MAX_TYPE_FILTERS).map(({ eventType, count }) => {
        const active = selectedTypes.has(eventType);
        return (
          <LatchPad
            key={eventType}
            on={active}
            onClick={() => onToggle(eventType)}
            aria-pressed={active}
            className="flex h-8 items-center gap-2 px-3"
          >
            {eventLabel(eventType)}
            <span className="font-mono tabular-nums opacity-70">{count.toLocaleString()}</span>
          </LatchPad>
        );
      })}
      {selectedTypes.size > 0 ? (
        <Button variant="ghost" size="xs" onClick={onClear}>
          Clear
        </Button>
      ) : null}
    </div>
  );
}

function EventRow({
  event,
  employees,
  isExpanded,
  onToggle,
}: {
  event: AuditEvent;
  employees: Employee[];
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const payload = parsePayload(event.payloadJson);
  const { label, tone, detail } = describeEvent(event.eventType, payload, employees);

  return (
    <div>
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={onToggle}
        className="display-row flex-wrap gap-y-1 xl:flex-nowrap"
      >
        <span className="w-36 shrink-0 text-code-sm tabular-nums text-muted-foreground">
          {formatDate(event.createdAt)}, {formatTime(event.createdAt, { seconds: true })}
        </span>
        <span className="w-56 shrink-0" data-event-type={event.eventType}>
          <Lamp label={label} tone={tone} />
        </span>
        <span className="w-36 shrink-0 truncate text-body-sm">
          {actorLabel({ id: event.actorId, kind: event.actorKind }, employees)}
        </span>
        {detail ? (
          <span
            className="min-w-0 basis-full truncate text-caption text-muted-foreground xl:flex-1"
            title={detail}
          >
            {detail}
          </span>
        ) : null}
      </button>

      {isExpanded ? (
        <pre className="max-h-52 overflow-auto border-t border-hairline px-4 py-3 text-code-sm">
          {payload ? JSON.stringify(payload, null, 2) : 'This event carries no readable details.'}
        </pre>
      ) : null}
    </div>
  );
}

const DESCRIPTION = 'Every recorded action, who took it, and when.';

interface AuditViewProps {
  companyId: string | null;
  employees: Employee[];
}

export function AuditView({ companyId, employees }: AuditViewProps) {
  const { data: everyone = employees } = useEveryEmployee(companyId);
  // Filter state
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set());
  const [who, setWho] = useState(ANYONE);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Build filter object
  const filter = useMemo<AuditFilter | null>(() => {
    if (!companyId) return null;
    const f: AuditFilter = {
      companyId,
      ...actorFilter(who),
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    };
    if (selectedTypes.size > 0) f.eventTypes = [...selectedTypes];
    if (dateFrom) f.fromMs = localInstant(dateFrom, DAY_START);
    if (dateTo) f.toMs = localInstant(dateTo, DAY_END);
    return f;
  }, [companyId, selectedTypes, who, dateFrom, dateTo, page]);

  const { data: events = [], isLoading, isError, refetch } = useAuditEvents(filter);
  const { data: stats } = useAuditStats(companyId);
  const exportMutation = useAuditExport();

  const handleToggleType = useCallback((type: string) => {
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
    setPage(0);
  }, []);

  const handleClearTypes = useCallback(() => {
    setSelectedTypes(new Set());
    setPage(0);
  }, []);

  const handleExport = useCallback(
    (format: 'csv' | 'json') => {
      if (!filter) return;
      exportMutation.mutate({ filter, format });
    },
    [filter, exportMutation],
  );

  const isFiltered = selectedTypes.size > 0 || who !== ANYONE || dateFrom !== '' || dateTo !== '';

  if (!companyId) {
    return (
      <div className="rack">
        <ViewHeader title="Audit Log" description={DESCRIPTION} />
        <ViewState
          state="empty"
          title="No workspace selected"
          description="Choose a workspace to read its log."
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[480px] flex-col gap-1">
      <ViewHeader
        title="Audit Log"
        description={
          stats
            ? `${plural(stats.totalEvents, 'event')} recorded, ${stats.eventsToday.toLocaleString()} today.`
            : DESCRIPTION
        }
        actions={
          <>
            {exportMutation.isSuccess ? (
              <output className="text-caption text-muted-foreground">
                Saved to Downloads as {exportMutation.data.filePath.split(/[\\/]/).pop()}
              </output>
            ) : null}
            {exportMutation.isError ? (
              <span role="alert" className="text-caption text-fault">
                {errorMessage(exportMutation.error)}
              </span>
            ) : null}
            <Button
              variant="outline"
              size="xs"
              onClick={() => handleExport('csv')}
              disabled={exportMutation.isPending}
            >
              Export CSV
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={() => handleExport('json')}
              disabled={exportMutation.isPending}
            >
              Export JSON
            </Button>
          </>
        }
      />

      <Plate className="min-h-0 flex-1" bodyClassName="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <NativeSelect
            aria-label="Who"
            value={who}
            onChange={(e) => {
              setWho(e.target.value);
              setPage(0);
            }}
            className="min-w-56 flex-1 xl:max-w-64"
          >
            <option value={ANYONE}>Anyone</option>
            <option value={OPERATOR}>{OPERATOR_LABEL}</option>
            <option value={SYSTEM}>{SYSTEM_LABEL}</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </NativeSelect>
          <div className="flex items-center gap-3">
            <Input
              type="date"
              aria-label="From date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(0);
              }}
              className="w-44"
            />
            <span className="text-caption text-muted-foreground">to</span>
            <Input
              type="date"
              aria-label="To date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(0);
              }}
              className="w-44"
            />
          </div>
        </div>

        {stats && stats.topEventTypes.length > 0 ? (
          <EventTypeChips
            allTypes={stats.topEventTypes}
            selectedTypes={selectedTypes}
            onToggle={handleToggleType}
            onClear={handleClearTypes}
          />
        ) : null}

        {isLoading ? (
          <SubviewState state="loading" title="Loading audit events" />
        ) : isError ? (
          <SubviewState
            state="error"
            title="The audit log could not be loaded"
            action={
              <Button size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : events.length === 0 ? (
          <SubviewState
            state="empty"
            title={isFiltered ? 'No events match these filters' : 'Nothing recorded yet'}
          />
        ) : (
          <Glass className="min-h-0 flex-1 divide-y divide-hairline overflow-y-auto">
            {events.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                employees={everyone}
                isExpanded={expandedId === event.id}
                onToggle={() => setExpandedId(expandedId === event.id ? null : event.id)}
              />
            ))}
          </Glass>
        )}

        <div className="flex items-center justify-between text-caption text-muted-foreground">
          <span>
            {events.length > 0
              ? `Events ${page * PAGE_SIZE + 1} to ${page * PAGE_SIZE + events.length}`
              : ''}
            {events.length > 0 && stats && !isFiltered
              ? ` of ${stats.totalEvents.toLocaleString()}`
              : ''}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="xs"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Previous
            </Button>
            <span>Page {page + 1}</span>
            <Button
              variant="outline"
              size="xs"
              disabled={events.length < PAGE_SIZE}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </Plate>
    </div>
  );
}
