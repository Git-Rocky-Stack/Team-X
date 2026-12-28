import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button.js';
import { NativeSelect } from '@/components/ui/native-select.js';

/** Things joined to one object: people on a ticket, tickets in a project, attached files. */
export function LinkList({ children }: { children: ReactNode }) {
  return <ul className="glass divide-y divide-hairline">{children}</ul>;
}

interface LinkRowProps {
  primary: string;
  secondary?: string;
  /** Lamp or other readout before the Remove button. */
  trailing?: ReactNode;
  /** Opens the linked thing. Leave out when it has no view of its own. */
  onOpen?: () => void;
  removeLabel: string;
  onRemove: () => void;
  disabled: boolean;
}

export function LinkRow({
  primary,
  secondary,
  trailing,
  onOpen,
  removeLabel,
  onRemove,
  disabled,
}: LinkRowProps) {
  const text = (
    <>
      <span className="block truncate text-body-sm">{primary}</span>
      {secondary ? (
        <span className="block truncate text-caption text-muted-foreground">{secondary}</span>
      ) : null}
    </>
  );
  return (
    <li className="display-row">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 rounded-inset text-left hover:underline"
        >
          {text}
        </button>
      ) : (
        <span className="min-w-0 flex-1">{text}</span>
      )}
      {trailing}
      <Button
        size="xs"
        variant="ghost"
        onClick={onRemove}
        disabled={disabled}
        aria-label={removeLabel}
      >
        Remove
      </Button>
    </li>
  );
}

interface LinkPickerProps {
  label: string;
  placeholder: string;
  options: { value: string; label: string }[];
  onPick: (value: string) => void;
  disabled: boolean;
  /** The id of a text that says what linking does. */
  describedBy?: string;
}

/** Choosing an option links it at once; there is nothing else to confirm. */
export function LinkPicker({
  label,
  placeholder,
  options,
  onPick,
  disabled,
  describedBy,
}: LinkPickerProps) {
  if (options.length === 0) return null;
  return (
    <NativeSelect
      value=""
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onChange={(event) => onPick(event.target.value)}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </NativeSelect>
  );
}
