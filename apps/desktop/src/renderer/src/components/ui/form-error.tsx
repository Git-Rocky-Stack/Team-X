import { errorMessage } from '@/lib/errors.js';

/** Why the last action failed, next to the control that caused it. Nothing when it did not. */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-caption text-fault">
      {errorMessage(error)}
    </p>
  );
}
