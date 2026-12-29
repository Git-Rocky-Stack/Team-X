/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

import { StepLog } from './step-log.js';

import { installBridge, renderView } from '@/test/harness';

const stop = vi.fn();
let bridge: ReturnType<typeof installBridge>;

beforeEach(() => {
  stop.mockReset().mockResolvedValue({ stopped: true });
  bridge = installBridge({ command: { stop, getRunSnapshot: async () => null } });
  renderView(<StepLog runId="r-1" threadId="th-1" onOpenThread={vi.fn()} onDismiss={vi.fn()} />);
});

const stopKey = () => screen.getByRole('button', { name: 'Stop agentic run' });

it('stops its run once, and the run itself says when it is over', async () => {
  let answer: (result: { stopped: boolean }) => void = () => undefined;
  stop.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  await userEvent.click(stopKey());
  expect(stopKey()).toHaveTextContent('Stopping');
  expect(stopKey()).toBeDisabled();
  answer({ stopped: true });
  await waitFor(() => expect(stopKey()).toBeEnabled());
  expect(stop).toHaveBeenCalledExactlyOnceWith({ runId: 'r-1' });

  bridge.emit({
    type: 'agentic.failed',
    companyId: 'co-1',
    payload: { runId: 'r-1', threadId: 'th-1', reason: 'canceled', message: 'Canceled.' },
  });
  expect(screen.queryByRole('button', { name: 'Stop agentic run' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Close' })).toBeVisible();

  // Someone did this on purpose, so nothing is red and nothing sounds an alarm.
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/failed/i)).toBeNull();
  expect(screen.getByText('Stopped')).toHaveAttribute('data-lamp', 'off');
  expect(screen.getByText('Stopped before it finished.')).toBeVisible();
});

it('shows no error among the steps when someone stopped the run', () => {
  // The loop ends each run that found no answer with a step that says why.
  const end = { reason: 'canceled', message: 'Run canceled by caller.' };
  bridge.emit({
    type: 'agent.step',
    companyId: 'co-1',
    payload: {
      runId: 'r-1',
      threadId: 'th-1',
      stepIndex: 0,
      kind: 'error',
      data: end,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      provider: 'ollama-local',
      model: 'worker',
    },
  });
  bridge.emit({
    type: 'agentic.failed',
    companyId: 'co-1',
    payload: { runId: 'r-1', threadId: 'th-1', ...end },
  });
  expect(screen.getByRole('article', { name: 'Step 1: stopped' })).toHaveTextContent(
    /^StoppedStep 1$/,
  );
  expect(document.querySelector('[data-lamp="fault"]')).toBeNull();
  expect(screen.queryByText(/caller|error/i)).toBeNull();
});

it('says that a run failed when it did', () => {
  bridge.emit({
    type: 'agentic.failed',
    companyId: 'co-1',
    payload: { runId: 'r-1', threadId: 'th-1', reason: 'budget_timeout', message: 'Time is up.' },
  });
  expect(screen.getByText('Failed')).toHaveAttribute('data-lamp', 'fault');
  expect(screen.getByRole('alert')).toHaveTextContent('Reached the time limit per run.');
});

it('says why a stop failed', async () => {
  stop.mockRejectedValue(new Error('The app is closing.'));
  await userEvent.click(stopKey());
  expect(await screen.findByRole('alert')).toHaveTextContent('The app is closing.');
  expect(stopKey()).toBeEnabled();
});

it('says so when there was nothing to stop, until the run says that it is over', async () => {
  stop.mockResolvedValue({ stopped: false });
  await userEvent.click(stopKey());
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The run did not stop. It may have ended already.',
  );
  bridge.emit({
    type: 'agentic.completed',
    companyId: 'co-1',
    payload: {
      runId: 'r-1',
      threadId: 'th-1',
      totalSteps: 1,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
    },
  });
  expect(screen.queryByRole('alert')).toBeNull();
});
