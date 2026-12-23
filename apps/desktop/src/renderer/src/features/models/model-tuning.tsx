import { useState } from 'react';

import { TUNING_FIELDS, type TuningDraft, parseTuning } from './tuning-params.js';

import { DetailSection } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { useResetAdvanced, useSetAdvancedParams } from '@/hooks/use-local-gguf.js';

export function ModelTuning({ modelId }: { modelId: string }) {
  const save = useSetAdvancedParams();
  const reset = useResetAdvanced();
  const [draft, setDraft] = useState<TuningDraft>({});

  const { params, invalid } = parseTuning(draft);
  const isBlank = Object.values(draft).every((value) => value.trim() === '');
  const result = save.isSuccess ? 'Saved' : reset.isSuccess ? 'Back to auto' : null;

  return (
    <DetailSection title="Tuning">
      {/* The runtime stores the form whole and cannot read it back, so the form says so. */}
      <p className="text-body-sm text-muted-foreground">
        A blank field is tuned automatically for this computer. Saving replaces any tuning saved
        before.
      </p>
      <div className="grid grid-cols-4 gap-4">
        {TUNING_FIELDS.map((field) => (
          <Field
            key={field.key}
            label={field.label}
            htmlFor={`tuning-${field.key}`}
            hint={invalid.has(field.key) ? undefined : field.hint}
          >
            <Input
              id={`tuning-${field.key}`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="Auto"
              aria-invalid={invalid.has(field.key)}
              value={draft[field.key] ?? ''}
              onChange={(event) => {
                const { value } = event.target;
                save.reset();
                reset.reset();
                setDraft((current) => ({ ...current, [field.key]: value }));
              }}
            />
            {invalid.has(field.key) ? (
              <p role="alert" className="text-caption text-fault">
                {field.integer ? 'Enter a whole number' : 'Enter a number'}
              </p>
            ) : null}
          </Field>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="xs"
          disabled={isBlank || invalid.size > 0 || save.isPending}
          onClick={() => {
            reset.reset();
            save.mutate({ id: modelId, params });
          }}
        >
          {save.isPending ? 'Saving…' : 'Save tuning'}
        </Button>
        <Button
          variant="outline"
          size="xs"
          disabled={reset.isPending}
          onClick={() => {
            save.reset();
            reset.mutate(modelId, { onSuccess: () => setDraft({}) });
          }}
        >
          {reset.isPending ? 'Resetting…' : 'Reset to auto'}
        </Button>
        {result ? <output className="text-caption text-muted-foreground">{result}</output> : null}
        <FormError error={save.error ?? reset.error} />
      </div>
    </DetailSection>
  );
}
