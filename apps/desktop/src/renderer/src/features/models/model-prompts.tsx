import type { LocalModel } from '@team-x/shared-types';
import { useState } from 'react';

import { DetailSection } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Textarea } from '@/components/ui/textarea.js';
import { useSetChatTemplate, useSetSystemPrompt } from '@/hooks/use-local-gguf.js';
import { cn } from '@/lib/utils.js';

interface OverrideFieldProps {
  id: string;
  label: string;
  placeholder: string;
  saveLabel: string;
  /** The override in force, or null when the model’s own default is. */
  saved: string | null;
  save: { isPending: boolean; isSuccess: boolean; error: unknown };
  /** An emptied field saves null: no override, not an empty one. */
  onSave: (value: string | null) => void;
  /** The value is code, not prose. */
  code?: boolean;
}

function OverrideField({
  id,
  label,
  placeholder,
  saveLabel,
  saved,
  save,
  onSave,
  code = false,
}: OverrideFieldProps) {
  // Null until touched, so a refetch fills the field but never overwrites typing.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved ?? '';
  const isDirty = value !== (saved ?? '');

  return (
    <Field label={label} htmlFor={id}>
      <Textarea
        id={id}
        rows={3}
        value={value}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        className={cn(code && 'text-code-sm')}
      />
      <div className="flex items-center gap-3 pt-1">
        <Button
          variant="outline"
          size="xs"
          disabled={!isDirty || save.isPending}
          onClick={() => onSave(value.trim() ? value : null)}
        >
          {save.isPending ? 'Saving…' : saveLabel}
        </Button>
        {save.isSuccess && !isDirty ? (
          <output className="text-caption text-muted-foreground">Saved</output>
        ) : null}
        <FormError error={save.error} />
      </div>
    </Field>
  );
}

export function ModelPrompts({ model }: { model: LocalModel }) {
  const setPrompt = useSetSystemPrompt();
  const setTemplate = useSetChatTemplate();

  return (
    <DetailSection title="Prompts">
      <OverrideField
        id="model-system-prompt"
        label="System prompt"
        placeholder="Leave empty to use the model's own."
        saveLabel="Save prompt"
        saved={model.systemPromptOverride}
        save={setPrompt}
        onSave={(prompt) => setPrompt.mutate({ id: model.id, prompt })}
      />
      <OverrideField
        id="model-chat-template"
        label="Chat template"
        placeholder="Leave empty to use the one in the model file."
        saveLabel="Save template"
        saved={model.chatTemplateOverride}
        save={setTemplate}
        onSave={(template) => setTemplate.mutate({ id: model.id, template })}
        code
      />
    </DetailSection>
  );
}
