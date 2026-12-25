import type { ReactNode } from 'react';

import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet.js';
import { cn } from '@/lib/utils.js';

interface DetailSheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name and summary; the panel inside shows its own heading. */
  label: string;
  description: string;
  className?: string;
  children: ReactNode;
}

/** The drawer one thing opens in. The panel inside brings its own heading and Close. */
export function DetailSheet({
  open,
  onClose,
  label,
  description,
  className,
  children,
}: DetailSheetProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent showClose={false} className={cn('gap-0 p-0 max-w-[640px]', className)}>
        <SheetTitle asChild>
          <span className="sr-only">{label}</span>
        </SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {open ? children : null}
      </SheetContent>
    </Sheet>
  );
}
