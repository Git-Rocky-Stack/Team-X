import { createContext, useContext } from 'react';

/** The control a `Field` labels, and the hint printed under it. */
export const FieldContext = createContext<{ controlId: string; hintId: string } | null>(null);

/** `aria-describedby` for a control: its own, or else the hint of the field that names it. */
export function useFieldHint(id: string | undefined, describedBy: string | undefined) {
  const field = useContext(FieldContext);
  return describedBy ?? (field && field.controlId === id ? field.hintId : undefined);
}
