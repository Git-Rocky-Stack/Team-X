import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

interface PlateTitleProps {
  title: string;
  /** Short readout beside the title: a count, a state. */
  note?: string;
  /** Lamp or pad at the end of the line. */
  children?: ReactNode;
  className?: string;
}

/** A title cut into the plate, running on into a milled line. */
export function PlateTitle({ title, note, children, className }: PlateTitleProps) {
  return (
    <div className={cn('flex min-h-8 items-center gap-3', className)}>
      <h2 className="text-engrave">{title}</h2>
      {note ? <span className="text-caption text-muted-foreground">{note}</span> : null}
      <span aria-hidden="true" className="milled-line flex-1" />
      {children ? <div className="flex items-center gap-2">{children}</div> : null}
    </div>
  );
}
