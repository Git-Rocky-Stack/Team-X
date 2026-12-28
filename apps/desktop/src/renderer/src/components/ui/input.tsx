import * as React from 'react';

import { useFieldHint } from './field-context.js';

import { cn } from '@/lib/utils';

const TEMPORAL_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

/** One line on amber glass. */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, 'aria-describedby': ownDescription, ...props }, ref) => {
    const describedBy = useFieldHint(props.id, ownDescription);
    if (type !== undefined && TEMPORAL_TYPES.has(type)) {
      return (
        <TemporalInput
          ref={ref}
          className={className}
          type={type}
          aria-describedby={describedBy}
          {...props}
        />
      );
    }
    return (
      <input
        type={type}
        aria-describedby={describedBy}
        className={cn(
          'field h-10 w-full min-w-0 px-3 text-body-sm disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

/**
 * Date and time field. The browser's calendar and clock glyphs are hidden
 * (globals.css); a `Set` key opens the same native picker.
 */
const TemporalInput = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, disabled, ...props }, ref) => {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);
    return (
      <span
        className={cn(
          'field flex h-10 w-full min-w-0 items-stretch overflow-hidden text-body-sm',
          // An empty date still prints its format, which must not read as a value.
          props.value === '' && 'text-muted-foreground',
          disabled && 'opacity-50',
          className,
        )}
      >
        <input
          ref={inputRef}
          disabled={disabled}
          className="min-w-0 flex-1 bg-transparent pl-3 pr-1 tabular-nums text-inherit outline-none disabled:cursor-not-allowed"
          {...props}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={props.type === 'time' ? 'Open time picker' : 'Open date picker'}
          className="field-key disabled:pointer-events-none"
          onClick={() => inputRef.current?.showPicker()}
        >
          Set
        </button>
      </span>
    );
  },
);
TemporalInput.displayName = 'TemporalInput';

export { Input };
