import type { HTMLAttributes, ReactNode } from 'react';

import { PlateTitle } from './plate-title';
import { Screws } from './screws';

import { cn } from '@/lib/utils';

interface PlateProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** Engraved section title. Leave it out when the view header already says it. */
  title?: string;
  /** Short readout beside the title: a count, a state. */
  note?: string;
  /** Lamp or pad at the end of the title line. */
  action?: ReactNode;
  /** Applied to the content area below the title, e.g. `space-y-4`. */
  bodyClassName?: string;
}

/** A section of a view: a brushed plate screwed to the rack (DESIGN.md, Materials). */
export function Plate({
  title,
  note,
  action,
  children,
  className,
  bodyClassName,
  ...props
}: PlateProps) {
  return (
    <section className={cn('plate flex flex-col px-8 py-4', className)} {...props}>
      <Screws />
      {title ? (
        <PlateTitle title={title} note={note} className="mb-4">
          {action}
        </PlateTitle>
      ) : null}
      <div className={cn('plate-body', bodyClassName)}>{children}</div>
    </section>
  );
}
