import { type KeyboardEvent, useId } from 'react';

import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useAskCopilot } from '@/hooks/use-copilot.js';

interface CopilotAskProps {
  companyId: string | null;
  /** Held by the drawer, so a half-written question survives closing it. */
  draft: string;
  onDraftChange: (next: string) => void;
  /** The answer streams into this thread. */
  onAsked: (threadId: string) => void;
}

/** A question for the Copilot. The answer opens in the chat drawer. */
export function CopilotAsk({ companyId, draft, onDraftChange, onAsked }: CopilotAskProps) {
  const inputId = useId();
  const ask = useAskCopilot();
  const question = draft.trim();
  const canAsk = companyId !== null && question.length > 0 && !ask.isPending;

  function submit() {
    if (!canAsk) return;
    ask.mutate(
      { companyId, text: question },
      {
        onSuccess: ({ threadId }) => {
          onDraftChange('');
          onAsked(threadId);
        },
      },
    );
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field label="Ask the Copilot" htmlFor={inputId}>
        <Textarea
          id={inputId}
          value={draft}
          onChange={(event) => {
            if (ask.isError) ask.reset();
            onDraftChange(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Why is the frontend team behind?"
          className="min-h-16 resize-none"
          disabled={!companyId || ask.isPending}
          data-copilot-ask-input=""
        />
      </Field>
      <div data-copilot-ask-error={ask.isError ? '' : undefined}>
        <FormError error={ask.error} />
      </div>
      <div className="flex items-center justify-between gap-4">
        <p className="text-caption text-muted-foreground">
          Ctrl Enter asks. The answer opens in Chat.
        </p>
        <Button type="submit" size="sm" disabled={!canAsk} data-copilot-ask-submit="">
          {ask.isPending ? 'Asking…' : 'Ask'}
        </Button>
      </div>
    </form>
  );
}
