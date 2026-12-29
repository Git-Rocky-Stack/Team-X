import { useState } from 'react';

import { Button } from '@/components/ui/button.js';
import { ipc } from '@/lib/ipc.js';

interface StopRunButtonProps {
  runId: string;
  /** Why the run did not stop, or null when a new try begins. */
  onError: (error: Error | null) => void;
}

/** Stops an agent run, in the palette and in its conversation in Chat. */
export function StopRunButton({ runId, onError }: StopRunButtonProps) {
  const [stopping, setStopping] = useState(false);

  async function stop() {
    setStopping(true);
    onError(null);
    try {
      // The run's own closing event, not this call, is what ends the transcript.
      const { stopped } = await ipc.command.stop({ runId });
      if (!stopped) onError(new Error('The run did not stop. It may have ended already.'));
    } catch (error) {
      onError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      setStopping(false);
    }
  }

  return (
    <Button
      size="sm"
      variant="outline"
      onClick={stop}
      disabled={stopping}
      aria-label="Stop agentic run"
    >
      {stopping ? 'Stopping' : 'Stop'}
    </Button>
  );
}
