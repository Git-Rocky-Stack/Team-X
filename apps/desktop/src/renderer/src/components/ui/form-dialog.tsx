import type { FormEvent, ReactNode } from 'react';

import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { FormError } from '@/components/ui/form-error.js';
import { cn } from '@/lib/utils.js';

interface FormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** One sentence: what submitting this does. */
  description: string;
  submitLabel: string;
  pendingLabel: string;
  pending: boolean;
  /** Required fields are filled in. */
  canSubmit: boolean;
  onSubmit: () => void;
  /** Failure of the last submit. Shown above the buttons, where the eye already is. */
  error?: unknown;
  className?: string;
  children: ReactNode;
}

/** A dialog that collects a few fields and submits them. Long forms scroll; the buttons stay put. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  pendingLabel,
  pending,
  canSubmit,
  onSubmit,
  error,
  className,
  children,
}: FormDialogProps) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit && !pending) onSubmit();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showClose={false}
        className={cn('max-h-[88vh] grid-rows-[auto_minmax(0,1fr)]', className)}
      >
        <DialogHeader className="pr-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col gap-4">
          {/* The negative margin leaves room for focus rings inside the scroller. */}
          <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto p-1">{children}</div>
          <FormError error={error} />
          <DialogFooter>
            <Button variant="outline" size="sm" type="button" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!canSubmit || pending}>
              {pending ? pendingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
