import { type ChangeEvent, type KeyboardEvent, useState } from 'react';

interface TypedValueOptions<T> {
  saved: T;
  format: (value: T) => string;
  /** The value the text stands for, or null when it stands for none. */
  parse: (text: string) => T | null;
  onSave: (next: T) => void;
}

/**
 * A field that saves when you leave it or press Enter. Until then the text is
 * only on screen; text that means nothing falls back to the saved value.
 */
export function useTypedValue<T>({ saved, format, parse, onSave }: TypedValueOptions<T>) {
  const [text, setText] = useState<string | null>(null);

  function commit() {
    if (text === null) return;
    const next = parse(text);
    setText(null);
    if (next !== null && next !== saved) onSave(next);
  }

  return {
    value: text ?? format(saved),
    onChange: (event: ChangeEvent<HTMLInputElement>) => setText(event.target.value),
    onBlur: commit,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      commit();
    },
  };
}

/** A number inside its limits, or null when the text is not a number. */
export function parseNumber(
  text: string,
  { min, max, decimals = 0 }: { min: number; max: number; decimals?: number },
): number | null {
  const value = text.trim() === '' ? Number.NaN : Number(text);
  if (!Number.isFinite(value)) return null;
  return Number(Math.max(min, Math.min(max, value)).toFixed(decimals));
}
