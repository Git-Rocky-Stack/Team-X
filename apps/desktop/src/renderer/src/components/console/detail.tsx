import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button.js';
import { cn } from '@/lib/utils.js';

interface DetailHeaderProps {
  title: string;
  /** One quiet line under the title: lamp, counts, owner. */
  meta?: ReactNode;
  /** Actions on the whole object, left of Close. */
  actions?: ReactNode;
  onClose: () => void;
}

/**
 * Top of every panel that shows one ticket, project, goal, schedule entry,
 * thread or meeting. DetailBody and DetailFooter follow it in a `flex-col`.
 */
export function DetailHeader({ title, meta, actions, onClose }: DetailHeaderProps) {
  return (
    <header className="shrink-0 px-8 pt-6">
      <div className="flex items-start justify-between gap-4 pb-4">
        <div className="min-w-0">
          <h2 className="line-clamp-3 text-heading">{title}</h2>
          {meta ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
              {meta}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          <Button variant="outline" size="xs" onClick={onClose} aria-label="Close detail">
            Close
          </Button>
        </div>
      </div>
      <div className="milled-line" />
    </header>
  );
}

/** The part of a detail panel that scrolls. */
export function DetailBody({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        // 24px and the 8px scrollbar add up to the 32px of the header above it.
        'min-h-0 flex-1 space-y-6 overflow-y-auto py-6 pl-8 pr-6 [scrollbar-gutter:stable]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** What stays in reach below it: a composer, or a note on why there is none. */
export function DetailFooter({ children }: { children: ReactNode }) {
  return (
    <footer className="shrink-0 px-8 pb-6">
      <div className="milled-line mb-4" />
      {children}
    </footer>
  );
}

/** A titled block inside a detail panel. */
export function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <h3 className="text-engrave">{title}</h3>
        <span aria-hidden="true" className="milled-line flex-1" />
      </div>
      {children}
    </section>
  );
}

export interface DetailFact {
  label: string;
  /** Words when there is nothing to show ("Not set"), never a dash. */
  value: string;
}

/** Label and value pairs that describe the object, in a display well. */
export function DetailFacts({ facts }: { facts: readonly DetailFact[] }) {
  return (
    <dl className="glass divide-y divide-hairline">
      {facts.map((fact) => (
        <div key={fact.label} className="flex items-baseline justify-between gap-4 px-4 py-2">
          <dt className="shrink-0 text-caption text-muted-foreground">{fact.label}</dt>
          <dd className="min-w-0 break-words text-right text-body-sm">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
