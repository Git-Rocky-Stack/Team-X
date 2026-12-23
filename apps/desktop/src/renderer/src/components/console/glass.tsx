import type { HTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

interface GlassProps extends HTMLAttributes<HTMLDivElement> {
  /** Cyan (default) is what the app reports; amber is what you set. */
  tone?: 'cyan' | 'amber';
}

/** A lit display behind a lens. Dark in both finishes (DESIGN.md, Materials). */
export function Glass({ tone = 'cyan', className, ...props }: GlassProps) {
  return <div className={cn('glass', tone === 'amber' && 'glass-amber', className)} {...props} />;
}
