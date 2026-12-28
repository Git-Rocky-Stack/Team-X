import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import { StepCard } from './step-card.js';
import { StopRunButton } from './stop-run-button.js';

import { Lamp } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useAgentStepStream } from '@/hooks/use-agent-step-stream.js';
import { formatUsd, plural } from '@/lib/format.js';
import { runEndReason } from '@/lib/run-end-reason.js';

interface StepLogProps {
  runId: string;
  threadId: string;
  onOpenThread: () => void;
  onDismiss: () => void;
}

/** Watch an agent run step by step, and stop it. Replaces the palette's input while a run is open. */
/** Someone stops a run on purpose, so that is not a fault. */
const LAMP = {
  running: { label: 'Working', tone: 'live' },
  completed: { label: 'Done', tone: 'go' },
  failed: { label: 'Failed', tone: 'fault' },
  stopped: { label: 'Stopped', tone: 'off' },
} as const;

export function StepLog({ runId, threadId, onOpenThread, onDismiss }: StepLogProps) {
  // The run id lets the hook fetch steps that finished before it subscribed.
  const { steps, result } = useAgentStepStream(threadId, runId);
  const listRef = useRef<HTMLUListElement>(null);
  const [stopError, setStopError] = useState<Error | null>(null);
  const running = result === null;
  const wasStopped = result?.kind === 'failed' && result.payload.reason === 'canceled';

  // Follow new steps while the run is going; leave the reader alone once it has ended.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step is the trigger, not an input
  useEffect(() => {
    const list = listRef.current;
    if (running && list) list.scrollTop = list.scrollHeight;
  }, [steps.length, running]);

  // The closing event also counts the final answer's tokens, so it wins over the sum.
  const totals = useMemo(() => {
    if (result) return result.payload;
    return steps.reduce(
      (sum, step) => ({
        tokensIn: sum.tokensIn + step.tokensIn,
        tokensOut: sum.tokensOut + step.tokensOut,
        costUsd: sum.costUsd + step.costUsd,
      }),
      { tokensIn: 0, tokensOut: 0, costUsd: 0 },
    );
  }, [steps, result]);

  function moveBetweenSteps(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const cards = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-step-kind]')];
    if (cards.length === 0) return;
    event.preventDefault();
    const current = cards.findIndex((card) => card.contains(document.activeElement));
    const next =
      event.key === 'ArrowDown'
        ? Math.min(current + 1, cards.length - 1)
        : Math.max((current === -1 ? cards.length : current) - 1, 0);
    cards[next]?.focus();
  }

  return (
    <>
      <header className="flex items-center gap-3">
        <h2 className="text-engrave">Copilot run</h2>
        <Lamp
          className="ml-auto"
          {...LAMP[running ? 'running' : wasStopped ? 'stopped' : result.kind]}
        />
      </header>

      {/* The list only hands focus to the steps inside it; it is not a control itself. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <ul
        ref={listRef}
        aria-label="Agent step transcript"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to be reachable by keyboard
        tabIndex={0} // eslint-disable-line jsx-a11y/no-noninteractive-tabindex
        onKeyDown={moveBetweenSteps}
        className="tray max-h-[50vh] min-h-48 divide-y divide-hairline overflow-y-auto"
      >
        {steps.length === 0 && result?.kind !== 'failed' ? (
          <li className="px-4 py-3 text-body-sm text-muted-foreground">
            {running ? 'Waiting for the first step.' : 'The run ended without taking a step.'}
          </li>
        ) : null}
        {steps.map((step) => (
          <li key={step.stepIndex}>
            <StepCard step={step} />
          </li>
        ))}
        {wasStopped ? (
          <li className="px-4 py-3 text-body-sm">{runEndReason(result.payload.reason)}.</li>
        ) : null}
        {result?.kind === 'failed' && !wasStopped ? (
          <li role="alert" className="space-y-1 px-4 py-3">
            <Lamp label="Run failed" tone="fault" />
            <p className="text-body-sm">{runEndReason(result.payload.reason)}.</p>
            <p className="text-caption text-muted-foreground">{result.payload.message}</p>
          </li>
        ) : null}
      </ul>

      {running ? <FormError error={stopError} /> : null}

      <footer className="flex items-center justify-between gap-4">
        <p className="text-caption tabular-nums text-muted-foreground">
          {plural(steps.length, 'step')}, {plural(totals.tokensIn + totals.tokensOut, 'token')}
          {/* A run does not say whether its model has a price, so zero is not called free. */}
          {totals.costUsd > 0 ? `, ${formatUsd(totals.costUsd)}` : null}
        </p>
        <div className="flex gap-2">
          {running ? (
            <StopRunButton runId={runId} onError={setStopError} />
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={onDismiss}>
                Close
              </Button>
              <Button size="sm" onClick={onOpenThread} aria-label="Open thread in chat drawer">
                Open thread
              </Button>
            </>
          )}
        </div>
      </footer>
    </>
  );
}
