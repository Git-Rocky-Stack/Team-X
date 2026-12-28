import * as React from 'react';

import { useFieldHint } from './field-context.js';

import { cn } from '@/lib/utils';

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, 'aria-describedby': describedBy, ...props }, ref) => (
    <textarea
      aria-describedby={useFieldHint(props.id, describedBy)}
      className={cn(
        'field block min-h-20 w-full px-3 py-2 text-body-sm disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      ref={ref}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';

export { Textarea };
