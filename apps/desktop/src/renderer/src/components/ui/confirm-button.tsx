import { useState } from 'react';

import { Button } from '@/components/ui/button.js';

interface ConfirmButtonProps {
  label: string;
  /** What the second press does, spelled out: "Delete project". */
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  onConfirm: () => void;
  /** Data attributes for the button, e.g. a hook a test selects on. */
  [attribute: `data-${string}`]: string;
}

/**
 * A destructive action that takes two presses. The first arms the button and
 * spells out the consequence; moving focus away or pressing Escape disarms it.
 */
export function ConfirmButton({
  label,
  confirmLabel,
  pendingLabel,
  pending,
  onConfirm,
  ...attributes
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  return (
    <Button
      {...attributes}
      size="xs"
      variant={armed ? 'destructive' : 'outline'}
      disabled={pending}
      onBlur={() => setArmed(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && armed) {
          // Escape would otherwise also close the drawer this sits in.
          event.stopPropagation();
          event.preventDefault();
          setArmed(false);
        }
      }}
      onClick={() => {
        if (armed) onConfirm();
        setArmed(!armed);
      }}
    >
      {pending ? pendingLabel : armed ? confirmLabel : label}
    </Button>
  );
}
