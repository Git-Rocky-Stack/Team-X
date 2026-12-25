import type { useDirectChat } from './use-direct-chat.js';

import { MessageComposer } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { plural } from '@/lib/format.js';

interface ComposerProps {
  recipient: string;
  chat: ReturnType<typeof useDirectChat>;
}

/** What the user should know before writing the next message. */
function noteFor({ heldBecause, queuedCount, isBusy }: ComposerProps['chat']) {
  if (heldBecause) return heldBecause;
  if (queuedCount > 0) return `${plural(queuedCount, 'message')} queued until this reply finishes.`;
  return isBusy ? 'Your next message waits until this reply finishes.' : undefined;
}

/** Writes to one employee. It stays open while they reply: what you send then is queued. */
export function Composer({ recipient, chat }: ComposerProps) {
  return (
    <MessageComposer
      label={`Message ${recipient}`}
      submitLabel={chat.isBusy ? 'Queue' : 'Send'}
      pending={chat.isSending}
      error={chat.error}
      note={noteFor(chat)}
      actions={
        chat.isBusy && chat.threadId ? (
          <Button size="sm" variant="outline" onClick={chat.stop} disabled={chat.isStopping}>
            {chat.isStopping ? 'Stopping…' : 'Stop'}
          </Button>
        ) : null
      }
      onSend={chat.send}
    />
  );
}
