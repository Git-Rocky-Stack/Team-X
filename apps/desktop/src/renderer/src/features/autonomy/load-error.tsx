import { SubviewState, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { errorMessage } from '@/lib/errors.js';

interface LoadErrorProps {
  title: string;
  error: unknown;
  onRetry: () => void;
  /** Already on a plate: show the display alone. */
  inPlate?: boolean;
}

/** A read that failed: what broke, why, and Retry. */
export function LoadError({ title, error, onRetry, inPlate = false }: LoadErrorProps) {
  const State = inPlate ? SubviewState : ViewState;
  return (
    <State
      state="error"
      title={title}
      description={errorMessage(error)}
      action={
        <Button size="xs" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  );
}
