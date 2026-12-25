import { cn } from '@/lib/utils';

/** Holds the place of a value that is still loading. */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-inset bg-foreground/10', className)} {...props} />;
}

export { Skeleton };
