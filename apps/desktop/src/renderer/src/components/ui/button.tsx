import { type VariantProps, cva } from 'class-variance-authority';
import * as React from 'react';

import { cn } from '@/lib/utils';

const buttonVariants = cva('inline-flex shrink-0 items-center justify-center gap-2 text-button', {
  variants: {
    variant: {
      /** The one thing the view or dialog is asking for. One lit pad at a time. */
      default: 'pad pad-lit',
      outline: 'pad',
      /** Armed: the next press destroys something. */
      destructive: 'pad pad-fault',
      /** Legend only, for a repeated action inside a row. */
      ghost:
        'rounded-inset text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50',
    },
    size: {
      default: 'h-10 px-6',
      sm: 'h-9 px-4',
      xs: 'h-8 px-3',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'default',
  },
});

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  ),
);
Button.displayName = 'Button';

export { Button };
