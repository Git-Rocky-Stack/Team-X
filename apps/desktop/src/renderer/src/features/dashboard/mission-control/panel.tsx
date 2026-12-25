import type { ReactNode } from 'react';

import { Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { errorMessage } from '@/lib/errors.js';

interface PanelQuery {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

interface DashboardPanelProps {
  /** Selector stem: `agent-runs` yields `agent-runs-error`, `agent-runs-empty`, `agent-runs-ready`. */
  id: string;
  title: string;
  /** Right of the title, e.g. `6 recent`. */
  count?: string;
  /** Control at the end of the title line, usually the way through to the full view. */
  action?: ReactNode;
  query: PanelQuery;
  empty: { title: string; description: string } | null;
  children: ReactNode;
}

/**
 * One Mission Control panel. It owns the loading, error and empty states, so a
 * panel only describes its data and what a full one looks like.
 */
export function DashboardPanel({
  id,
  title,
  count,
  action,
  query,
  empty,
  children,
}: DashboardPanelProps) {
  const state = query.isLoading ? 'loading' : query.isError ? 'error' : empty ? 'empty' : 'ready';

  return (
    <Plate
      title={title}
      note={count}
      action={action}
      data-dashboard-panel={id}
      data-dashboard-panel-state={`${id}-${state}`}
    >
      {state === 'loading' ? (
        <SubviewState state="loading" title={`Loading ${title.toLowerCase()}`} />
      ) : null}
      {state === 'error' ? (
        <SubviewState
          state="error"
          title={`${title} could not load`}
          description={errorMessage(query.error)}
          action={
            <Button type="button" variant="outline" size="xs" onClick={() => query.refetch()}>
              Retry
            </Button>
          }
        />
      ) : null}
      {state === 'empty' && empty ? <SubviewState state="empty" {...empty} /> : null}
      {state === 'ready' ? children : null}
    </Plate>
  );
}

/** Title control that leaves the dashboard for the panel's full view. */
export function PanelLink({
  label,
  ariaLabel,
  onClick,
}: {
  label: string;
  ariaLabel: string;
  onClick: () => void;
}) {
  return (
    <Button variant="ghost" size="xs" onClick={onClick} aria-label={ariaLabel}>
      {label}
    </Button>
  );
}
