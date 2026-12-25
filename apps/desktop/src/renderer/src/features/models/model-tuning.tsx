import { useState } from 'react';

import { TUNING_FIELDS, type TuningDraft, parseTuning, tuningText } from './tuning-params.js';

import { DetailSection } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import {
  useAdvancedParams,
  useResetAdvanced,
  useSetAdvancedParams,
} from '@/hooks/use-local-gguf.js';

export function ModelTuning({ modelId }: { modelId: string }) {
  const saved = useAdvancedParams(modelId);
  const save = useSetAdvancedParams();
  const reset = useResetAdvanced();
  // Only the fields that were typed in, so a late answer fills the rest.
  const [draft, setDraft] = useState<TuningDraft>({});

  const savedText = tuningText(saved.data);
  const values = { ...savedText, ...draft };
  const { params, invalid } = parseTuning(values);
  const isDirty = TUNING_FIELDS.some(({ key }) => values[key].trim() !== savedText[key]);
  const isAuto = TUNING_FIELDS.every(({ key }) => values[key].trim() === '');
  const result = save.isSuccess ? 'Saved' : reset.isSuccess ? 'Back to auto' : null;

  return (
    <DetailSection title="Tuning">
      <p className="text-body-sm text-muted-foreground">
        A blank field is tuned automatically for this computer. Changes apply the next time the
        model loads.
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
              value={values[field.key]}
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
          // Saving writes every field, so it waits until the saved ones are known.
          disabled={!saved.isSuccess || !isDirty || invalid.size > 0 || save.isPending}
          onClick={() => {
            reset.reset();
            save.mutate({ id: modelId, params }, { onSuccess: () => setDraft({}) });
          }}
        >
          {save.isPending ? 'Saving…' : 'Save tuning'}
        </Button>
        <Button
          variant="outline"
          size="xs"
          disabled={isAuto || reset.isPending}
          onClick={() => {
            save.reset();
            reset.mutate(modelId, { onSuccess: () => setDraft({}) });
          }}
        >
          {reset.isPending ? 'Resetting…' : 'Reset to auto'}
        </Button>
        {result ? <output className="text-caption text-muted-foreground">{result}</output> : null}
        <FormError error={saved.error ?? save.error ?? reset.error} />
      </div>
    </DetailSection>
  );
}
