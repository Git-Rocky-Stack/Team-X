import { useEffect } from 'react';

import { Lamp } from './lamp';
import { Screws } from './screws';

import { Button } from '@/components/ui/button.js';

const VISIBLE_MS = 6_000;

interface NoticeProps {
  message: string;
  /** A failure is announced at once and stays until it is closed. */
  failed?: boolean;
  /** Present only when there is a real way back. */
  onUndo?: () => void;
  onDismiss: () => void;
  [attribute: `data-${string}`]: string;
}

/** What the last action did, once the thing it was started from is gone. */
export function Notice({ message, failed = false, onUndo, onDismiss, ...attributes }: NoticeProps) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message restarts the clock
  useEffect(() => {
    if (failed) return;
    const timer = window.setTimeout(onDismiss, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [message, failed, onDismiss]);

  return (
    <div
      {...attributes}
      role={failed ? 'alert' : 'status'}
      className="plate plate-raised fixed bottom-12 left-1/2 z-50 flex max-w-xl -translate-x-1/2 animate-panel-in items-center gap-4 px-8 py-3"
    >
      <Screws />
      {failed ? <Lamp label="Failed" tone="fault" /> : null}
      <span className="min-w-0 break-words text-body-sm">{message}</span>
      <span className="flex shrink-0 gap-1">
        {onUndo ? (
          <Button size="xs" variant="outline" onClick={onUndo}>
            Undo
          </Button>
        ) : null}
        <Button size="xs" variant="ghost" onClick={onDismiss} aria-label="Close message">
          Close
        </Button>
      </span>
    </div>
  );
}
