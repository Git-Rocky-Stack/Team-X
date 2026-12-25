import {
  MAX_NAME_LENGTH,
  type WorkspaceFieldErrors,
  type WorkspaceTheme,
} from './workspace-rules.js';

import { Field } from '@/components/ui/field.js';
import { Input } from '@/components/ui/input.js';
import { cn } from '@/lib/utils.js';

/** Which form the fields are in. Ids and test hooks are built from it. */
type WorkspaceForm = 'create-company' | 'company-settings';

interface WorkspaceIdentityFieldsProps {
  form: WorkspaceForm;
  name: string;
  slug: string;
  errors: WorkspaceFieldErrors;
  onNameChange: (next: string) => void;
  onSlugChange: (next: string) => void;
}

/** Name and slug: the two fields that say which workspace this is. */
export function WorkspaceIdentityFields({
  form,
  name,
  slug,
  errors,
  onNameChange,
  onSlugChange,
}: WorkspaceIdentityFieldsProps) {
  const field = (key: 'name' | 'slug', hint: string) => ({
    hint: errors[key] ? (
      <span className="text-fault" {...{ [`data-${form}-error`]: key }}>
        {errors[key]}
      </span>
    ) : (
      hint
    ),
    control: {
      id: `${form}-${key}`,
      'aria-invalid': errors[key] !== null,
      [`data-${form}-field`]: key,
    },
  });
  const nameField = field('name', 'Shown at the top of the window.');
  const slugField = field('slug', 'Used in file names. Lowercase, digits, hyphens.');

  return (
    <>
      <Field label="Workspace name" htmlFor={nameField.control.id} hint={nameField.hint}>
        <Input
          {...nameField.control}
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder="Dynasty-X"
          maxLength={MAX_NAME_LENGTH + 20}
        />
      </Field>
      <Field label="Slug" htmlFor={slugField.control.id} hint={slugField.hint}>
        <Input
          {...slugField.control}
          value={slug}
          onChange={(event) => onSlugChange(event.target.value)}
          placeholder="dynasty-x"
          maxLength={80}
          spellCheck={false}
        />
      </Field>
    </>
  );
}

const THEMES: readonly { value: WorkspaceTheme; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

const THEME_PAD = 'pad pad-latch flex h-10 flex-1 items-center justify-center text-button';

interface WorkspaceThemeFieldProps {
  form: WorkspaceForm;
  value: WorkspaceTheme;
  onChange: (next: WorkspaceTheme) => void;
}

/** The finish of the metal: graphite or aluminum. `RadioPads` with a hook on each pad. */
export function WorkspaceThemeField({ form, value, onChange }: WorkspaceThemeFieldProps) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-silk text-muted-foreground">Finish</legend>
      <div className="flex gap-1">
        {THEMES.map((theme) => (
          <label
            key={theme.value}
            className={cn(THEME_PAD, theme.value === value && 'pad-on')}
            {...{ [`data-${form}-theme`]: theme.value }}
          >
            <input
              type="radio"
              name={`${form}-theme`}
              value={theme.value}
              checked={theme.value === value}
              onChange={() => onChange(theme.value)}
              className="sr-only"
            />
            {theme.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
