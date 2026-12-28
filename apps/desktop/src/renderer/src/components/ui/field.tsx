import { type ReactNode, useMemo } from 'react';

import { FieldContext } from './field-context.js';

import { Label } from '@/components/ui/label.js';
import { cn } from '@/lib/utils.js';

interface FieldProps {
  label: string;
  htmlFor: string;
  /** One short line under the control: a unit, a limit, a consequence. */
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** A labelled control, with its hint read out after its name. Every form row in the app is one of these. */
export function Field({ label, htmlFor, hint, className, children }: FieldProps) {
  const hintId = `${htmlFor}-hint`;
  const context = useMemo(
    () => (hint ? { controlId: htmlFor, hintId } : null),
    [hint, htmlFor, hintId],
  );
  return (
    <FieldContext.Provider value={context}>
      <div className={cn('min-w-0 space-y-1', className)}>
        <Label htmlFor={htmlFor}>{label}</Label>
        {children}
        {hint ? (
          <p id={hintId} className="text-caption text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}
