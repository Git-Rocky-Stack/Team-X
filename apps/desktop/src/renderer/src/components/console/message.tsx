import { memo } from 'react';

import { RichText } from '@/components/ui/rich-text.js';
import { cn } from '@/lib/utils.js';

interface MessageProps {
  /** Who wrote it. Left out when the panel title already says so. */
  author?: string;
  /** Written by the person using the app. */
  mine?: boolean;
  /** Markdown as it was written. */
  children: string;
}

/**
 * One message in a chat, a ticket or a meeting. What you wrote is amber, like
 * every other thing you set; replies are long, so they read off the plate.
 * Memoized: a reply streaming in below would parse every message's Markdown
 * again with each token.
 */
export const Message = memo(function Message({ author, mine = false, children }: MessageProps) {
  return (
    <article
      className={cn('min-w-0 space-y-1 px-4 py-3', mine ? 'glass glass-amber ml-12' : 'tray mr-12')}
      data-message-author={mine ? 'user' : 'other'}
    >
      {author ? <p className="text-silk text-muted-foreground">{author}</p> : null}
      <RichText className={mine ? 'text-body-sm' : 'text-body'}>{children}</RichText>
    </article>
  );
});

/** What the system noted in between: joins, status changes. */
export function MessageNote({ children }: { children: string }) {
  return <RichText className="text-caption text-muted-foreground">{children}</RichText>;
}
