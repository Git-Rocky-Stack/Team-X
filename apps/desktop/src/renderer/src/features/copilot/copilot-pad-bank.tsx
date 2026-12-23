import { useId } from 'react';

import { LatchPad } from '@/components/console/index.js';
import { cn } from '@/lib/utils.js';

interface CopilotPadBankProps<T extends string> {
  label: string;
  /** `data-` attribute that names each pad, for tests that drive the drawer. */
  hook: `data-${string}`;
  options: readonly T[];
  optionLabel: (option: T) => string;
  value: T;
  onChange: (next: T) => void;
  className?: string;
}

/** `Segmented` with its label on top and pads that share the drawer's width evenly. */
export function CopilotPadBank<T extends string>({
  label,
  hook,
  options,
  optionLabel,
  value,
  onChange,
  className,
}: CopilotPadBankProps<T>) {
  const labelId = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a toolbar of filters, not a form section
    <div role="group" aria-labelledby={labelId} className={cn('min-w-0 space-y-1', className)}>
      <span id={labelId} className="block text-silk text-muted-foreground">
        {label}
      </span>
      <div className="flex gap-1">
        {options.map((option) => (
          <LatchPad
            key={option}
            on={option === value}
            aria-pressed={option === value}
            onClick={() => onChange(option)}
            className="h-8 flex-auto px-1"
            {...{ [hook]: option }}
          >
            {optionLabel(option)}
          </LatchPad>
        ))}
      </div>
    </div>
  );
}
