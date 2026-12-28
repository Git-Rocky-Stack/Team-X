import type { ComponentPropsWithoutRef } from 'react';

import { cn } from '@/lib/utils.js';

interface LatchPadProps extends ComponentPropsWithoutRef<'button'> {
  /** Pressed in, with its slit lit. */
  on: boolean;
}

/** A key that stays in. Say what `on` means to a screen reader: `aria-pressed`, `aria-current` or `aria-expanded`. */
export function LatchPad({ on, className, ...props }: LatchPadProps) {
  return (
    <button
      type="button"
      className={cn('pad pad-latch h-10 px-4 text-button', on && 'pad-on', className)}
      {...props}
    />
  );
}
