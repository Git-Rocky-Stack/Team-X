import type { ReactNode } from 'react';

import { Glass } from './glass';
import { Lamp } from './lamp';
import { Plate } from './plate';

import { cn } from '@/lib/utils';

interface SubviewStateProps {
  state: 'loading' | 'empty' | 'error';
  title: string;
  /** One sentence: what to do next. */
  description?: string;
  /** The way forward: Retry, or the action that fills the empty state. */
  action?: ReactNode;
  testId?: string;
  className?: string;
}

/** The one loading, empty and error state, shown on the display the content would use. */
export function SubviewState({
  state,
  title,
  description,
  action,
  testId,
  className,
}: SubviewStateProps) {
  return (
    <Glass
      data-testid={testId}
      data-state={state}
      data-fill=""
      role={state === 'error' ? 'alert' : undefined}
      aria-busy={state === 'loading' || undefined}
      className={cn(
        'flex min-h-32 flex-col items-center justify-center gap-3 p-6 text-center',
        className,
      )}
    >
      {state === 'loading' ? <Lamp label="Loading" tone="live" /> : null}
      {state === 'error' ? <Lamp label="Fault" tone="fault" /> : null}
      <div className="space-y-1">
        <p className="glow text-body-strong">{title}</p>
        {description ? (
          <p className="mx-auto max-w-[56ch] text-body-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action}
    </Glass>
  );
}

/** The state of a whole view: the same display, filling its own plate. */
export function ViewState(props: SubviewStateProps) {
  return (
    <Plate>
      <SubviewState {...props} />
    </Plate>
  );
}
