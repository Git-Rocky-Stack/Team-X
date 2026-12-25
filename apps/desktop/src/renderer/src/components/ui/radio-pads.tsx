import { type ReactNode, useId } from 'react';

import { cn } from '@/lib/utils.js';

export interface RadioPadOption<T extends string> {
  value: T;
  label: string;
}

interface RadioPadsProps<T extends string> {
  label: string;
  options: readonly RadioPadOption<T>[];
  value: T | null;
  onChange: (next: T) => void;
  disabled?: boolean;
  /** One short line under the pads: what the current choice means. */
  hint?: ReactNode;
  className?: string;
}

/**
 * One choice from a few, inside a form: radio buttons drawn as latching pads.
 * `Segmented` is the same control for filters, where choosing takes effect at once.
 */
export function RadioPads<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  hint,
  className,
}: RadioPadsProps<T>) {
  const name = useId();
  return (
    <fieldset className={cn('min-w-0 space-y-1', className)} disabled={disabled}>
      <legend className="mb-1 text-silk text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                'pad pad-latch flex h-10 flex-1 items-center justify-center px-4 text-button',
                'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50',
                selected && 'pad-on',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
      {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
    </fieldset>
  );
}
