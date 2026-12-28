import type { Employee, IpcCommandHistoryEntry } from '@team-x/shared-types';
import { useCallback, useState } from 'react';

import { commandActorLabel, sortByNewestFirst, truncateText } from './commands-view-helpers.js';

import { Lamp, Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { intentLabel } from '@/features/command/intent-labels.js';
import { useCommandHistory } from '@/hooks/use-command.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { errorMessage } from '@/lib/errors.js';
import { formatRelative } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';

/** Rows shown. The history repo keeps 20 per workspace; the rest are in Audit. */
const MAX_ROWS = 10;

function CommandRow({
  entry,
  employees,
}: {
  entry: IpcCommandHistoryEntry;
  employees: ReadonlyArray<Pick<Employee, 'id' | 'name'>>;
}) {
  const [copied, setCopied] = useState(false);

  const onCopy = useCallback(async () => {
    const text = entry.text?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // The clipboard can be locked by another app. Copying again is the whole recovery.
    }
  }, [entry.text]);

  const actorLabel = commandActorLabel(entry.actorId, employees);
  const label = intentLabel(entry.intent);
  const outcomeOk = entry.outcome === 'ok';
  const previewText = entry.text?.trim() || `(${label})`;
  const truncated = truncateText(previewText);

  return (
    <button type="button" onClick={onCopy} title="Copy this command" className="display-row group">
      <span className="w-20 shrink-0 text-caption text-muted-foreground">
        {formatRelative(entry.executedAt)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-sm">{truncated}</span>
        <span className="block truncate text-caption text-muted-foreground">
          {label}, by {actorLabel}
        </span>
      </span>
      <span
        aria-live="polite"
        className={cn(
          'text-button text-muted-foreground transition-opacity',
          !copied && 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
        )}
      >
        {copied ? 'Copied' : 'Copy'}
      </span>
      <Lamp label={outcomeOk ? 'Done' : 'Failed'} tone={outcomeOk ? 'go' : 'fault'} />
    </button>
  );
}

interface CommandsViewProps {
  companyId: string | null;
}

export function CommandsView({ companyId }: CommandsViewProps) {
  const { data, isLoading, isError, error, refetch } = useCommandHistory(companyId, MAX_ROWS);
  const { data: employees = [] } = useEveryEmployee(companyId);

  const rows = sortByNewestFirst(data ?? []).slice(0, MAX_ROWS);

  return (
    <div className="rack" data-testid="commands-view">
      <ViewHeader
        title="Commands"
        description={`The last ${MAX_ROWS} commands typed in this workspace. Select one to copy it.`}
      />
      {!companyId ? (
        <ViewState
          state="empty"
          title="No workspace selected"
          description="Pick a workspace to see its commands."
        />
      ) : isLoading ? (
        <ViewState testId="commands-loading" state="loading" title="Loading commands" />
      ) : isError ? (
        <ViewState
          testId="commands-error-state"
          state="error"
          title="The command history could not be loaded"
          description={errorMessage(error)}
          action={
            <Button size="xs" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        <ViewState
          testId="commands-empty-state"
          state="empty"
          title="No commands yet"
          description="Press Ctrl K and type what you need."
        />
      ) : (
        <Plate title="Recent commands">
          <div className="glass divide-y divide-hairline" data-testid="commands-list">
            {rows.map((entry) => (
              <CommandRow key={entry.id} entry={entry} employees={employees} />
            ))}
          </div>
        </Plate>
      )}
    </div>
  );
}
