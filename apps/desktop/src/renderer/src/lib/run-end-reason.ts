import { STOPPED_BY_PERSON_ERROR } from '@team-x/shared-types';

import { humanize } from '@/lib/format.js';

/** Why an agent run ended early, by the code its `agentic.failed` event carries. */
const RUN_END_REASONS: Readonly<Record<string, string>> = {
  budget_iterations: 'Reached the limit of steps per run',
  budget_steps: 'Reached the limit of steps per run',
  budget_tokens: 'Reached the limit of tokens per run',
  budget_timeout: 'Reached the time limit per run',
  tool_call_invalid: 'Called a tool in a way it does not accept',
  tool_unknown: 'Called a tool that does not exist',
  tool_threw: 'A tool failed',
  tool_timeout: 'A tool took too long',
  provider_error: 'The model provider reported an error',
  canceled: 'Stopped before it finished',
};

export function runEndReason(reason: string): string {
  return RUN_END_REASONS[reason] ?? humanize(reason);
}

/** Why stopped work ended, in the words of the app instead of those of the log. */
export function stopReason(error: unknown): string {
  const stopped = runEndReason('canceled');
  if (typeof error !== 'string' || error === '') return stopped;
  return error.replace(STOPPED_BY_PERSON_ERROR, stopped);
}
