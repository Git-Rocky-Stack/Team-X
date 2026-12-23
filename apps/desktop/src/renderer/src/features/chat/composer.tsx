import { MessageComposer } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { plural } from '@/lib/format.js';

interface ComposerProps {
  recipient: string;
  onSend: (content: string, sent: () => void) => void;
  onQueue: (content: string) => void;
  onStop: () => void;
  queuedCount: number;
  isBusy: boolean;
  queueMode?: boolean;
  stopPending?: boolean;
  error?: unknown;
}

/** Writes to one employee. It stays open while they reply: what you send then is queued. */
export function Composer({
  recipient,
  onSend,
  onQueue,
  onStop,
  queuedCount,
  isBusy,
  queueMode = false,
  stopPending = false,
  error,
}: ComposerProps) {
  return (
    <MessageComposer
      label={`Message ${recipient}`}
      submitLabel={queueMode ? 'Queue' : 'Send'}
      error={error}
      note={
        queuedCount > 0
          ? `${plural(queuedCount, 'message')} queued until this reply finishes.`
          : queueMode
            ? 'Your next message waits until this reply finishes.'
            : undefined
      }
      actions={
        isBusy ? (
          <Button size="sm" variant="outline" onClick={onStop} disabled={stopPending}>
            {stopPending ? 'Stopping…' : 'Stop'}
          </Button>
        ) : undefined
      }
      onSend={(content, sent) => {
        if (queueMode) {
          onQueue(content);
          sent();
        } else {
          onSend(content, sent);
        }
      }}
    />
  );
}
