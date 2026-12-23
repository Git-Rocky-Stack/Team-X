import type { ReactNode } from 'react';

import { Screws } from './screws';

import { cn } from '@/lib/utils.js';

interface ViewHeaderProps {
  title: string;
  /** One sentence at most: what this view is for. */
  description?: ReactNode;
  /** Controls that act on the whole view, right-aligned. */
  actions?: ReactNode;
  className?: string;
}

/** The nameplate every view opens with. The view is named here and nowhere else. */
export function ViewHeader({ title, description, actions, className }: ViewHeaderProps) {
  return (
    <header
      className={cn(
        'plate flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 px-8 py-4',
        className,
      )}
    >
      <Screws />
      <div className="min-w-0">
        <h1 className="text-title">{title}</h1>
        {description ? (
          <p className="mt-1 max-w-[72ch] text-body-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
