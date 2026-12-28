import * as SheetPrimitive from '@radix-ui/react-dialog';
import * as React from 'react';

import { Screws } from '@/components/console/screws.js';
import { cn } from '@/lib/utils';

const Sheet = SheetPrimitive.Root;

interface SheetContentProps extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content> {
  /** Leave out the corner Close pad when the sheet's content brings its own. */
  showClose?: boolean;
}

/** A drawer: a full-height plate that slides over the right of the rack. */
const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ className, children, showClose = true, ...props }, ref) => (
  <SheetPrimitive.Portal>
    <SheetPrimitive.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/70" />
    <SheetPrimitive.Content
      ref={ref}
      className={cn(
        'plate plate-raised fixed inset-y-1 right-1 z-50 flex w-[calc(100vw-0.5rem)] animate-drawer-in flex-col gap-4 px-8 py-6 max-w-md',
        className,
      )}
      {...props}
    >
      <Screws />
      {children}
      {showClose ? (
        <SheetPrimitive.Close className="pad absolute right-8 top-4 z-10 h-8 px-3 text-button">
          Close
        </SheetPrimitive.Close>
      ) : null}
    </SheetPrimitive.Content>
  </SheetPrimitive.Portal>
));
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('space-y-1 pr-16', className)} {...props} />
);

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title ref={ref} className={cn('text-engrave', className)} {...props} />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn('text-body-sm text-muted-foreground', className)}
    {...props}
  />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle };
