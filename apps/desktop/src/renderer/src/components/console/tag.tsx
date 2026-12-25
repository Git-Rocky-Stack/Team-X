import type { HTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  /** Display type for ids, counts and timestamps. */
  mono?: boolean;
}

/** A neutral label for kinds, ids and counts. Anything with a state is a Lamp. */
export function Tag({ mono = false, className, children, ...props }: TagProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-inset border border-hairline-strong px-2 text-muted-foreground',
        mono ? 'text-code-sm tabular-nums' : 'text-silk leading-5',
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
