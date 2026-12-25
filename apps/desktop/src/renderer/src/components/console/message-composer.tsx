import { type ReactNode, useRef, useState } from 'react';

import { DetailFooter } from './detail.js';

import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { Textarea } from '@/components/ui/textarea.js';

interface MessageComposerProps {
  /** Names the field, and stands in it until something is typed. */
  label: string;
  submitLabel: string;
  /** Call `sent` once the message is away; until then the text stays in the field. */
  onSend: (content: string, sent: () => void) => void;
  pending?: boolean;
  error?: unknown;
  /** Replaces the shortcut hint when there is something more pressing to say. */
  note?: string;
  /** Pads beside the send pad. */
  actions?: ReactNode;
}

/** Writes into a chat, a ticket or a meeting. The same keys send in all three. */
export function MessageComposer({
  label,
  submitLabel,
  onSend,
  pending = false,
  error,
  note = 'Ctrl Enter sends.',
  actions,
}: MessageComposerProps) {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const content = text.trim();
  const ready = content.length > 0 && !pending;

  function send() {
    if (!ready) return;
    // What was typed since is the next message.
    onSend(content, () =>
      setText((now) => (now.startsWith(text) ? now.slice(text.length).trimStart() : now)),
    );
    field.current?.focus();
  }

  return (
    <DetailFooter>
      <div className="space-y-2">
        <Textarea
          ref={field}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              send();
            }
          }}
          aria-label={label}
          placeholder={label}
          className="max-h-52 min-h-16 resize-none"
          rows={3}
        />
        <FormError error={error} />
        <div className="flex items-center justify-between gap-3">
          <p className="text-caption text-muted-foreground">{note}</p>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <Button size="sm" onClick={send} disabled={!ready}>
              {submitLabel}
            </Button>
          </div>
        </div>
      </div>
    </DetailFooter>
  );
}
