import * as React from 'react';

import { useFieldHint } from './field-context.js';

import { cn } from '@/lib/utils';

/**
 * A native select on amber glass, with a `Set` key in place of the browser's
 * chevron. `className` styles the field; every other prop reaches the select.
 */
const NativeSelect = React.forwardRef<HTMLSelectElement, React.ComponentProps<'select'>>(
  ({ className, children, disabled, 'aria-describedby': describedBy, ...props }, ref) => (
    <span
      className={cn(
        'field flex h-10 w-full min-w-0 items-stretch overflow-hidden text-body-sm',
        disabled && 'opacity-50',
        className,
      )}
    >
      <select
        ref={ref}
        aria-describedby={useFieldHint(props.id, describedBy)}
        disabled={disabled}
        className="min-w-0 flex-1 cursor-pointer truncate bg-transparent px-3 text-inherit outline-none disabled:cursor-not-allowed"
        {...props}
      >
        {children}
      </select>
      <span aria-hidden="true" className="field-key pointer-events-none">
        Set
      </span>
    </span>
  ),
);
NativeSelect.displayName = 'NativeSelect';

export { NativeSelect };
