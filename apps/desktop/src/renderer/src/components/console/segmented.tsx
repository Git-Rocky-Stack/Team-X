import { useId } from 'react';

import { LatchPad } from './latch-pad';

import { cn } from '@/lib/utils.js';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Data attributes for the pad, e.g. a hook a test selects on. */
  [attribute: `data-${string}`]: string;
}

interface SegmentedProps<T extends string> {
  /** Names the group. Hidden visually unless `showLabel` is set. */
  label: string;
  showLabel?: boolean;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}

/** Pick one of a few: filters, ranges, modes. A bank of latching pads; the chosen one is lit. */
export function Segmented<T extends string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  className,
}: SegmentedProps<T>) {
  const labelId = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset's legend cannot sit inline with its options.
    <div
      role="group"
      aria-labelledby={labelId}
      className={cn('flex flex-wrap items-center gap-1', className)}
    >
      <span id={labelId} className={showLabel ? 'mr-2 text-silk text-muted-foreground' : 'sr-only'}>
        {label}
      </span>
      {options.map(({ value: option, label: legend, ...attributes }) => {
        const active = option === value;
        return (
          <LatchPad
            key={option}
            on={active}
            aria-pressed={active}
            onClick={() => onChange(option)}
            className="h-8 px-3"
            {...attributes}
          >
            {legend}
          </LatchPad>
        );
      })}
    </div>
  );
}
